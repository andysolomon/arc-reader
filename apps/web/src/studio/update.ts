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
import type * as TranscribeModel from "./transcribe/model";
import * as Transcribe from "./transcribe/update";

type Return = Update.Return<Model, Message, DictationMicService>;

/** Transcribe and Dictate start afresh each time one opens, and are let go when another tool does. */
const toolFor = (current: Model["tool"], tool: string): Model["tool"] => {
  if (!isFoldkitTool(tool)) return Option.none();
  const dictate = tool === "dictate";
  return Option.isSome(current) && current.value.dictate === dictate ? current : Option.some(Transcribe.init(dictate));
};

/** Opening Studio asks VoiceStudio what it is ready for. */
export const init = ({ touch, tool }: Flags): Return => ({
  model: { readiness: Readiness.Checking({ asked: 1 }), touch, tool: toolFor(Option.none(), tool) },
  commands: [CheckReadiness({ asked: 1 })],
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
  });
