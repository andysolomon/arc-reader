/**
 * UPDATE and INIT for the Studio frame. Pure: what it wants done comes back as a Command.
 */
import { Option } from "effect";
import { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { CheckReadiness } from "./commands";
import type { DictationMicService } from "./transcribe/commands";
import { Message, Readiness, type Flags, type Model } from "./model";
import { isFoldkitTool } from "./tools";
import type * as TermsModel from "./terms/model";
import * as Terms from "./terms/update";
import type * as TranscribeModel from "./transcribe/model";
import * as Transcribe from "./transcribe/update";

type Return = Update.Return<Model, Message, DictationMicService>;

/** Transcribe and Dictate start afresh each time one opens, and are let go when another tool does. */
const toolFor = (current: Model["tool"], tool: string): Model["tool"] => {
  if (!isFoldkitTool(tool)) return Option.none();
  const dictate = tool === "dictate";
  return Option.isSome(current) && current.value.dictate === dictate ? current : Option.some(Transcribe.init(dictate));
};

const toTerms = (message: TermsModel.Message) => Message.GotTermsMessage({ message });

/** Opening Studio asks VoiceStudio what it is ready for, and which model terms still need accepting. */
export function init({ touch, tool }: Flags): Return {
  const started = Update.foldChildInit(Terms.init(), {
    toParentModel: (terms: TermsModel.Model): Model => ({ readiness: Readiness.Checking({ asked: 1 }), touch, terms, tool: toolFor(Option.none(), tool) }),
    toParentMessage: toTerms,
  });
  return { model: started.model, commands: [CheckReadiness({ asked: 1 }), ...(started.commands ?? [])] };
}

const foldTerms = Update.foldChild({
  update: Terms.update,
  read: (model: Model) => Option.some(model.terms),
  write: (model: Model, terms: TermsModel.Model) => modifyFields(model, { terms: () => terms }),
  toParentMessage: toTerms,
});

/** Studio follows the page to another tool. */
export const reflectTool = (model: Model, tool: string): Model => {
  const next = toolFor(model.tool, tool);
  return next === model.tool ? model : modifyFields(model, { tool: () => next });
};

const foldTranscribe = Update.foldChild({
  update: Transcribe.update,
  read: (model: Model) => model.tool,
  write: (model: Model, tool: TranscribeModel.Model) => modifyFields(model, { tool: () => Option.some(tool) }),
  toParentMessage: (message: TranscribeModel.Message) => Message.GotTranscribeMessage({ message }),
});

const answers = (model: Model, asked: number) => model.readiness._tag === "Checking" && model.readiness.asked === asked;

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    // One ask at a time: Refresh waits for the answer.
    ClickedRefresh: () => {
      if (model.readiness._tag === "Checking") return { model };
      const asked = model.readiness.asked + 1;
      return { model: modifyFields(model, { readiness: () => Readiness.Checking({ asked }) }), commands: [CheckReadiness({ asked })] };
    },
    SucceededCheckReadiness: ({ asked, checks }) =>
      answers(model, asked) ? { model: modifyFields(model, { readiness: () => Readiness.Ready({ asked, checks }) }) } : { model },
    FailedCheckReadiness: ({ asked, error }) =>
      answers(model, asked) ? { model: modifyFields(model, { readiness: () => Readiness.Unavailable({ asked, error }) }) } : { model },
    MountedToolSlot: () => ({ model }),
    GotTranscribeMessage: ({ message }) => foldTranscribe(model, message),
    GotTermsMessage: ({ message }) => foldTerms(model, message),
  });
