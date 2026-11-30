/**
 * UPDATE and INIT for Clone and Design. Pure: what they want done comes back as a Command.
 */
import { Option } from "effect";
import { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { afterRecording, afterUpload } from "../reference";
import type * as ScriptModel from "../script/model";
import * as Script from "../script/update";
import { FinishRecording, InterpretDescription, SaveVoice, type WorkshopMicService } from "./commands";
import { Message, Mic, Work, type Model } from "./model";

type Return = Update.Return<Model, Message, WorkshopMicService>;

const toScript = (message: ScriptModel.Message) => Message.GotScriptMessage({ message });

/** Clone asks NPR for a passage to read as it opens; Design has nothing to load. */
export function init(mode: "clone" | "design"): Return {
  const started = Update.foldChildInit(Script.init(), {
    toParentModel: (script: ScriptModel.Model): Model => ({
      mode, name: "", chosen: Option.none(), files: 0, reference: "", filled: "", script, mic: Mic.Idle(), takes: 0, micError: "",
      description: "", design: Option.none(), work: Work.Idle(), saved: Option.none(), savedAvatar: Option.none(), status: "", error: "",
    }),
    toParentMessage: toScript,
  });
  return mode === "clone" ? started : { model: started.model };
}

const foldScript = Update.foldChild({
  update: Script.update,
  read: (model: Model) => Option.some(model.script),
  write: (model: Model, script: ScriptModel.Model) => modifyFields(model, { script: () => script }),
  toParentMessage: toScript,
});

const unsaved = (model: Model): Model => modifyFields(model, { saved: () => Option.none(), savedAvatar: () => Option.none() });
const chose = (model: Model, file: File | undefined): Model =>
  unsaved(modifyFields(model, { chosen: () => (file ? Option.some({ id: model.files + 1, file }) : Option.none()), files: (n) => n + 1 }));
const passage = (model: Model) => Option.match(model.script.script, { onNone: () => "", onSome: (script) => script.text });
const busy = (model: Model) => model.work._tag !== "Idle";

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ChangedName: ({ name }) => ({ model: unsaved(modifyFields(model, { name: () => name })) }),
    ChoseFile: ({ file }) => (busy(model) ? { model } : { model: { ...chose(model, Option.getOrUndefined(file)), ...afterUpload(model) } }),
    ChangedReference: ({ reference }) => ({ model: modifyFields(model, { reference: () => reference }) }),
    ChangedDescription: ({ description }) => ({ model: unsaved(modifyFields(model, { description: () => description, design: () => Option.none() })) }),

    ClickedRecord: () =>
      model.mic._tag !== "Idle" || busy(model) ? { model } : { model: modifyFields(model, { mic: () => Mic.Starting({ take: model.takes + 1 }), takes: (n) => n + 1, micError: () => "" }) },
    AcquiredMic: ({ take }) => (model.mic._tag === "Starting" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Recording({ take, seconds: 0 }) }) } : { model }),
    FailedAcquireMic: ({ error }) => ({ model: modifyFields(model, { mic: () => Mic.Idle(), micError: () => error }) }),
    TickedRecording: ({ take }) => {
      const { mic } = model;
      return mic._tag === "Recording" && mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Recording({ take, seconds: mic.seconds + 1 }) }) } : { model };
    },
    FailedRecording: ({ take }) =>
      model.mic._tag === "Recording" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Idle(), micError: () => "Recording failed. Please try again." }) } : { model },
    ClickedStopRecording: () => {
      const { mic } = model;
      return mic._tag === "Recording" ? { model: modifyFields(model, { mic: () => Mic.Finishing({ take: mic.take }) }), commands: [FinishRecording({ take: mic.take })] } : { model };
    },
    RecordedTake: ({ take, file }) => {
      if (model.mic._tag !== "Finishing" || model.mic.take !== take) return { model };
      const next = chose(modifyFields(model, { mic: () => Mic.Idle() }), file);
      return { model: { ...next, ...afterRecording(next, passage(next)) } };
    },
    FailedFinishRecording: ({ take }) => (model.mic._tag === "Finishing" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Idle() }) } : { model }),
    ReleasedMic: () => ({ model }),

    ClickedInterpret: () =>
      busy(model) || !model.description.trim()
        ? { model }
        : { model: modifyFields(model, { work: () => Work.Interpreting(), status: () => "", error: () => "" }), commands: [InterpretDescription({ description: model.description })] },
    SucceededInterpret: ({ design }) => ({ model: unsaved(modifyFields(model, { work: () => Work.Idle(), design: () => Option.some(design) })) }),
    FailedInterpret: ({ error }) => ({ model: modifyFields(model, { work: () => Work.Idle(), error: () => error }) }),

    ClickedSave: () => {
      if (busy(model) || Option.isSome(model.saved)) return { model };
      if (!model.name.trim()) return { model: modifyFields(model, { error: () => "Give your voice a name." }) };
      if (model.mode === "clone" && Option.isNone(model.chosen)) return { model: modifyFields(model, { error: () => "Choose or record a reference clip." }) };
      if (model.mode === "design" && Option.isNone(model.design)) return { model: modifyFields(model, { error: () => "Interpret your description first." }) };
      return {
        model: modifyFields(model, { work: () => Work.Saving(), status: () => "", error: () => "" }),
        commands: [SaveVoice({ mode: model.mode, name: model.name, reference: model.reference, file: Option.map(model.chosen, ({ file }) => file), design: model.design })],
      };
    },
    SucceededSave: ({ saved }) => ({ model: modifyFields(model, { work: () => Work.Idle(), saved: () => Option.some(saved), status: () => `${saved.name} saved to Voices.` }) }),
    FailedSave: ({ error }) => ({ model: modifyFields(model, { work: () => Work.Idle(), error: () => error }) }),

    ChangedSavedAvatar: ({ avatar }) => ({ model: modifyFields(model, { savedAvatar: () => avatar }) }),
    CompletedPreview: () => ({ model }),
    GotScriptMessage: ({ message }) => foldScript(model, message),
  });
