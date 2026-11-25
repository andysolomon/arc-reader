/**
 * UPDATE and INIT for Re-record. Pure: what it wants done comes back as a Command.
 */
import { Option } from "effect";
import { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import type * as ScriptModel from "../script/model";
import * as Script from "../script/update";
import { FinishRecording, LoadProfile, Rerecord, type RerecordMicService } from "./commands";
import { Loading, Message, Mic, type Model } from "./model";

type Return = Update.Return<Model, Message, RerecordMicService>;

const toScript = (message: ScriptModel.Message) => Message.GotScriptMessage({ message });

/** Opening asks VoiceStudio for the voice, and NPR for a passage to read. */
export function init(id: string): Return {
  const started = Update.foldChildInit(Script.init(), {
    toParentModel: (script: ScriptModel.Model): Model => ({
      id, loading: Loading.Loading(), avatar: Option.none(), name: "", chosen: Option.none(), files: 0, reference: "", filled: "",
      script, mic: Mic.Idle(), takes: 0, micError: "", saving: false, saved: false, status: "", error: "",
    }),
    toParentMessage: toScript,
  });
  return { model: started.model, commands: [LoadProfile({ id }), ...(started.commands ?? [])] };
}

const foldScript = Update.foldChild({
  update: Script.update,
  read: (model: Model) => Option.some(model.script),
  write: (model: Model, script: ScriptModel.Model) => modifyFields(model, { script: () => script }),
  toParentMessage: toScript,
});

const chose = (model: Model, file: File | undefined): Model =>
  modifyFields(model, { chosen: () => (file ? Option.some({ id: model.files + 1, file }) : Option.none()), files: (n) => n + 1, saved: () => false });

/** A recording was read from the passage: its words go into the reference, unless the user typed their own. */
const recorded = (model: Model): Model => {
  const text = Option.match(model.script.script, { onNone: () => "", onSome: (script) => script.text });
  return text && (model.reference === model.filled || !model.reference.trim()) ? modifyFields(model, { reference: () => text, filled: () => text }) : model;
};

/** An uploaded file wasn't read from the passage, so a filled-in passage goes. */
const uploaded = (model: Model): Model =>
  modifyFields(model, { reference: (reference) => (model.filled && reference === model.filled ? "" : reference), filled: () => "" });

const profileName = (model: Model) => (model.loading._tag === "Loaded" ? model.loading.profile.name : "");

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ChangedName: ({ name }) => ({ model: modifyFields(model, { name: () => name, saved: () => false }) }),
    ChoseFile: ({ file }) => (model.saving ? { model } : { model: uploaded(chose(model, Option.getOrUndefined(file))) }),
    ChangedReference: ({ reference }) => ({ model: modifyFields(model, { reference: () => reference, saved: () => false }) }),

    ClickedRecord: () =>
      model.mic._tag !== "Idle" || model.saving ? { model } : { model: modifyFields(model, { mic: () => Mic.Starting({ take: model.takes + 1 }), takes: (n) => n + 1, micError: () => "" }) },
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
    RecordedTake: ({ take, file }) =>
      model.mic._tag === "Finishing" && model.mic.take === take ? { model: recorded(chose(modifyFields(model, { mic: () => Mic.Idle() }), file)) } : { model },
    FailedFinishRecording: ({ take }) => (model.mic._tag === "Finishing" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Idle() }) } : { model }),
    ReleasedMic: () => ({ model }),

    ChangedAvatar: ({ avatar }) => ({ model: modifyFields(model, { avatar: () => avatar }) }),

    SucceededLoadProfile: ({ profile }) => ({ model: modifyFields(model, { loading: () => Loading.Loaded({ profile }), name: () => profile.name }) }),
    FailedLoadProfile: ({ error }) => ({ model: modifyFields(model, { loading: () => Loading.Failed({ error }) }) }),

    ClickedSave: () => {
      if (model.saving || model.saved) return { model };
      if (Option.isNone(model.chosen)) return { model: modifyFields(model, { error: () => "Choose or record a new reference clip." }) };
      if (!model.name.trim()) return { model: modifyFields(model, { error: () => "Give your voice a name." }) };
      // The name is sent only when it changed.
      const name = model.name.trim() === profileName(model) ? "" : model.name;
      return {
        model: modifyFields(model, { saving: () => true, status: () => "", error: () => "" }),
        commands: [Rerecord({ id: model.id, file: model.chosen.value.file, reference: model.reference, name })],
      };
    },
    SucceededRerecord: ({ profile }) => ({
      model: modifyFields(model, { saving: () => false, saved: () => true, loading: () => Loading.Loaded({ profile }), status: () => `${profile.name} now speaks with the new recording.` }),
    }),
    FailedRerecord: ({ error }) => ({ model: modifyFields(model, { saving: () => false, error: () => error }) }),

    CompletedPreview: () => ({ model }),
    GotScriptMessage: ({ message }) => foldScript(model, message),
  });
