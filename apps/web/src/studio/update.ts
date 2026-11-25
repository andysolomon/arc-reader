/**
 * UPDATE and INIT for the Studio frame. Pure: what it wants done comes back as a Command.
 */
import { Option } from "effect";
import { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { CheckReadiness } from "./commands";
import type { RerecordMicService } from "./rerecord/commands";
import type * as RerecordModel from "./rerecord/model";
import * as Rerecord from "./rerecord/update";
import type { DictationMicService } from "./transcribe/commands";
import { Message, Readiness, type Flags, type Model } from "./model";
import { isFoldkitTool, rerecordingOf } from "./tools";
import type * as TermsModel from "./terms/model";
import * as Terms from "./terms/update";
import type * as TranscribeModel from "./transcribe/model";
import * as Transcribe from "./transcribe/update";

type Return = Update.Return<Model, Message, DictationMicService | RerecordMicService>;

/** Transcribe and Dictate start afresh each time one opens, and are let go when another tool does. */
const toolFor = (current: Model["tool"], tool: string): Model["tool"] => {
  if (!isFoldkitTool(tool)) return Option.none();
  const dictate = tool === "dictate";
  return Option.isSome(current) && current.value.dictate === dictate ? current : Option.some(Transcribe.init(dictate));
};

const toTerms = (message: TermsModel.Message) => Message.GotTermsMessage({ message });

const toRerecord = (message: RerecordModel.Message) => Message.GotRerecordMessage({ message });

/** Opening Studio asks VoiceStudio what it is ready for, and which model terms still need accepting. */
export function init({ touch, tool, search }: Flags): Return {
  const started = Update.foldChildInit(Terms.init(), {
    toParentModel: (terms: TermsModel.Model): Model => ({ readiness: Readiness.Checking({ asked: 1 }), touch, terms, tool: toolFor(Option.none(), tool), rerecord: Option.none() }),
    toParentMessage: toTerms,
  });
  const opened = reflectTool(started.model, tool, search);
  return { model: opened.model, commands: [CheckReadiness({ asked: 1 }), ...(started.commands ?? []), ...(opened.commands ?? [])] };
}

const foldTerms = Update.foldChild({
  update: Terms.update,
  read: (model: Model) => Option.some(model.terms),
  write: (model: Model, terms: TermsModel.Model) => modifyFields(model, { terms: () => terms }),
  toParentMessage: toTerms,
});

/**
 * Studio follows the page to another tool: a Foldkit tool starts afresh as it opens, keeps its
 * state while the page stays on it, and is let go when the page leaves it.
 */
export function reflectTool(model: Model, tool: string, search: string): Return {
  const transcribe = toolFor(model.tool, tool);
  const withTool = transcribe === model.tool ? model : modifyFields(model, { tool: () => transcribe });
  const voice = rerecordingOf(tool, search);
  if (voice === null) return { model: Option.isNone(withTool.rerecord) ? withTool : modifyFields(withTool, { rerecord: () => Option.none() }) };
  if (Option.isSome(withTool.rerecord) && withTool.rerecord.value.id === voice) return { model: withTool };
  return Update.foldChildInit(Rerecord.init(voice), {
    toParentModel: (rerecord: RerecordModel.Model) => modifyFields(withTool, { rerecord: () => Option.some(rerecord) }),
    toParentMessage: toRerecord,
  });
}

const foldRerecord = Update.foldChild({
  update: Rerecord.update,
  read: (model: Model) => model.rerecord,
  write: (model: Model, rerecord: RerecordModel.Model) => modifyFields(model, { rerecord: () => Option.some(rerecord) }),
  toParentMessage: toRerecord,
});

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
    GotRerecordMessage: ({ message }) => foldRerecord(model, message),
  });
