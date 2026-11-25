/**
 * UPDATE and INIT for Transcribe and Dictate. Pure: what they want done comes back as a Command.
 */
import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { DownloadSubtitles, DownloadText, FinishRecording, SaveToLibrary, Transcribe, type DictationMicService } from "./commands";
import { Message, Mic, Work, type Model } from "./model";

type Return = Update.Return<Model, Message, DictationMicService>;

export const init = (dictate: boolean): Model => ({
  dictate, chosen: Option.none(), files: 0, mic: Mic.Idle(), takes: 0, micError: "",
  work: Work.Idle(), asked: 0, status: "", error: "", result: Option.none(), text: "", dirty: false,
});

/** A new recording or file: what was transcribed before no longer applies. */
const choose = (model: Model, file: Option.Option<File>): Model =>
  modifyFields(model, {
    chosen: () => Option.map(file, (f) => ({ id: model.files + 1, file: f })),
    files: (n) => n + 1,
    result: () => Option.none(),
    text: () => "",
    dirty: () => false,
  });

/** Send the chosen recording to be transcribed. */
function recognize(model: Model): Return {
  if (Option.isNone(model.chosen)) return { model };
  const asked = model.asked + 1;
  return {
    model: modifyFields(model, { work: () => Work.Transcribing({ asked }), asked: () => asked, status: () => "Transcribing…", error: () => "" }),
    commands: [Transcribe({ asked, file: model.chosen.value.file, dictate: model.dictate })],
  };
}

const busy = (model: Model) => model.work._tag !== "Idle";
const isTake = (model: Model, tag: Mic["_tag"], take: number) => model.mic._tag === tag && "take" in model.mic && model.mic.take === take;
const title = (model: Model) => Option.match(model.chosen, { onNone: () => "", onSome: ({ file }) => file.name.replace(/\.[^.]+$/, "") }) || "Dictation";
const domain = (model: Model) => Option.match(model.chosen, { onNone: () => "", onSome: ({ file }) => file.name }) || "Microphone";

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ChoseFile: ({ file }) => (busy(model) ? { model } : { model: choose(model, file) }),

    // Recording. The microphone opens when the Model asks for it (subscriptions.ts).
    ClickedRecord: () =>
      model.mic._tag !== "Idle" || busy(model)
        ? { model }
        : { model: modifyFields(model, { mic: () => Mic.Starting({ take: model.takes + 1 }), takes: (n) => n + 1, micError: () => "" }) },
    AcquiredMic: ({ take }) => (isTake(model, "Starting", take) ? { model: modifyFields(model, { mic: () => Mic.Recording({ take, seconds: 0 }) }) } : { model }),
    FailedAcquireMic: ({ error }) => ({ model: modifyFields(model, { mic: () => Mic.Idle(), micError: () => error }) }),
    TickedRecording: ({ take }) =>
      model.mic._tag === "Recording" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Recording({ take, seconds: (model.mic as { seconds: number }).seconds + 1 }) }) } : { model },
    FailedRecording: ({ take }) =>
      model.mic._tag === "Recording" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Idle(), micError: () => "Recording failed. Please try again." }) } : { model },
    ClickedStopRecording: () =>
      model.mic._tag === "Recording" ? { model: modifyFields(model, { mic: () => Mic.Finishing({ take: model.mic._tag === "Recording" ? model.mic.take : 0 }) }), commands: [FinishRecording({ take: model.mic.take })] } : { model },
    // A finished take is transcribed at once.
    RecordedTake: ({ take, file }) => (isTake(model, "Finishing", take) ? recognize(choose(modifyFields(model, { mic: () => Mic.Idle() }), Option.some(file))) : { model }),
    FailedFinishRecording: ({ take }) => (isTake(model, "Finishing", take) ? { model: modifyFields(model, { mic: () => Mic.Idle() }) } : { model }),
    ReleasedMic: () => ({ model }),

    // Transcribing
    ClickedTranscribe: () => (busy(model) ? { model } : recognize(model)),
    ClickedCancel: () =>
      model.work._tag === "Transcribing"
        ? {
          model: modifyFields(model, { work: () => Work.Idle(), status: () => "Stopped waiting. Server tasks can be resumed." }),
          commands: [Transcribe.Interrupt(() => Message.CompletedCancelTranscribe())],
        }
        : { model },
    SucceededTranscribe: ({ asked, transcript }) =>
      model.work._tag === "Transcribing" && model.work.asked === asked
        ? {
          model: modifyFields(model, {
            work: () => Work.Idle(), result: () => Option.some(transcript), text: () => transcript.text, dirty: () => false,
            status: () => (transcript.text.trim() ? "Transcript ready." : "No speech detected. Try a clearer recording."),
          }),
        }
        : { model },
    FailedTranscribe: ({ asked, error }) =>
      model.work._tag === "Transcribing" && model.work.asked === asked
        ? { model: modifyFields(model, { work: () => Work.Idle(), status: () => "", error: () => error }) }
        : { model },
    CompletedCancelTranscribe: () => ({ model }),

    // The transcript
    ChangedText: ({ text }) => ({ model: modifyFields(model, { text: () => text, dirty: () => true }) }),
    ClickedSave: () =>
      !model.text.trim() || busy(model)
        ? { model }
        : { model: modifyFields(model, { work: () => Work.Saving(), status: () => "", error: () => "" }), commands: [SaveToLibrary({ text: model.text, title: title(model), domain: domain(model) })] },
    SucceededSave: () => ({ model: modifyFields(model, { work: () => Work.Idle() }) }),
    FailedSave: ({ error }) => ({ model: modifyFields(model, { work: () => Work.Idle(), error: () => error }) }),
    ClickedDownloadText: () => (model.text.trim() ? { model, commands: [DownloadText({ text: model.text })] } : { model }),
    ClickedDownloadSubtitles: () => {
      const segments = Option.match(model.result, { onNone: () => [], onSome: (result) => result.segments ?? [] });
      return !model.dirty && segments.length ? { model, commands: [DownloadSubtitles({ segments })] } : { model };
    },
    CompletedDownload: () => ({ model }),

    CompletedPreview: () => ({ model }),
  });
