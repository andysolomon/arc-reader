/**
 * UPDATE and INIT for Dub. Pure: what it wants done comes back as a Command. Every change to the
 * draft is saved in this browser, so a reload picks up where it was.
 */
import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { CancelJob, ImportSubtitles, LoadDraft, LoadSavedVoices, SaveDraft, StartRender, TranscribeVideo, TranslateScript, UploadVideo } from "./commands";
import { LANGUAGES, Message, Profiles, Work, type Draft, type Model } from "./model";

type Return = Update.Return<Model, Message>;

/** Opening reads the saved draft and the saved voices. */
export const init = (): Return => ({
  model: {
    restored: false, draft: Option.none(), file: Option.none(), profiles: Profiles.Loading(), provider: "manual", preserve: true,
    storageError: "", work: Work.Idle(), status: "", error: "",
  },
  commands: [LoadDraft(), LoadSavedVoices()],
});

const STORAGE_ERROR = "This browser cannot save your dubbing draft. Keep this page open until the download is ready.";
const STOPPED = "Stopped waiting. Server tasks can be resumed.";

const busy = (model: Model) => model.work._tag !== "Idle";
/** The script and its settings can change only with nothing running and no server task in progress. */
export const editable = (model: Model) => Option.isSome(model.draft) && !busy(model) && !model.draft.value.taskId;

const changeDraft = (model: Model, change: (draft: Draft) => Draft): Model =>
  modifyFields(model, { draft: (draft) => Option.map(draft, change) });

/** Begin a piece of work: it shows as busy, and a new attempt clears the last one's status and error. */
const start = (model: Model, work: Work, status = ""): Model => modifyFields(model, { work: () => work, status: () => status, error: () => "" });

/** Follow a server task's progress until it reaches `terminal`. */
const follow = (model: Model, taskId: string, terminal: "ready" | "done"): Model => start(model, Work.Following({ taskId, terminal }), model.status);

/** A script line changed, so a rendered dub no longer matches it. */
const scriptChanged = (draft: Draft, segments: Draft["segments"]): Draft => ({ ...draft, segments, stage: "ready", renderedLanguage: undefined });

const step = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    LoadedDraft: ({ draft }) => ({ model: modifyFields(model, { restored: () => true, draft: () => draft }) }),
    SavedDraft: ({ kept }) => ({ model: modifyFields(model, { storageError: () => (kept ? "" : STORAGE_ERROR) }) }),
    SucceededLoadProfiles: ({ profiles }) => ({ model: modifyFields(model, { profiles: () => Profiles.Loaded({ profiles }) }) }),
    FailedLoadProfiles: ({ error }) => ({ model: modifyFields(model, { profiles: () => Profiles.Failed({ error }) }) }),

    ChoseVideo: ({ file }) => (busy(model) ? { model } : { model: modifyFields(model, { file: () => file }) }),
    ClickedUpload: () =>
      busy(model) || Option.isNone(model.file)
        ? { model }
        : { model: start(model, Work.Uploading(), "Uploading and preparing video…"), commands: [UploadVideo({ file: model.file.value })] },
    SucceededUpload: ({ jobId, taskId, filename }) => {
      const profile = model.profiles._tag === "Loaded" ? model.profiles.profiles[0]?.id ?? "" : "";
      const draft: Draft = { jobId, taskId, filename, segments: [], stage: "preparing", language: "en", profile };
      return { model: follow(modifyFields(model, { draft: () => Option.some(draft) }), taskId, "ready") };
    },

    ClickedResume: () => {
      if (busy(model) || Option.isNone(model.draft) || !model.draft.value.taskId) return { model };
      return { model: follow(model, model.draft.value.taskId, model.draft.value.stage === "preparing" ? "ready" : "done") };
    },
    ProgressedTask: ({ taskId, status }) => (model.work._tag === "Following" && model.work.taskId === taskId ? { model: modifyFields(model, { status: () => status }) } : { model }),
    FinishedTask: ({ taskId }) => {
      if (model.work._tag !== "Following" || model.work.taskId !== taskId) return { model };
      const prepared = model.work.terminal === "ready";
      return {
        model: modifyFields(changeDraft(model, (draft) => ({ ...draft, stage: prepared ? "ready" : "done", taskId: undefined })), {
          work: () => Work.Idle(),
          status: () => (prepared ? "Video ready. Transcribe it or import subtitles." : "Dub ready to download."),
        }),
      };
    },
    FailedTask: ({ taskId, error }) =>
      model.work._tag === "Following" && model.work.taskId === taskId ? { model: modifyFields(model, { work: () => Work.Idle(), status: () => "", error: () => error }) } : { model },

    // Stopping a task's progress leaves the task running on the server; stopping a request aborts it.
    ClickedStopWaiting: () => {
      const stopped = modifyFields(model, { work: () => Work.Idle(), status: () => STOPPED });
      const done = () => Message.CompletedStop();
      switch (model.work._tag) {
        case "Idle": return { model };
        case "Following": return { model: stopped };
        case "Uploading": return { model: stopped, commands: [UploadVideo.Interrupt(done)] };
        case "Transcribing": return { model: stopped, commands: [TranscribeVideo.Interrupt(done)] };
        case "Importing": return { model: stopped, commands: [ImportSubtitles.Interrupt(done)] };
        case "Translating": return { model: stopped, commands: [TranslateScript.Interrupt(done)] };
        case "StartingRender": return { model: stopped, commands: [StartRender.Interrupt(done)] };
        case "CancellingJob": return { model: stopped, commands: [CancelJob.Interrupt(done)] };
      }
    },
    CompletedStop: () => ({ model }),

    ClickedTranscribe: () =>
      !editable(model) ? { model } : { model: start(model, Work.Transcribing(), "Transcribing video…"), commands: [TranscribeVideo({ jobId: Option.getOrThrow(model.draft).jobId })] },
    SucceededTranscribe: ({ segments, sourceLang }) => ({
      model: modifyFields(changeDraft(model, (draft) => ({ ...scriptChanged(draft, segments), language: LANGUAGES.some(([code]) => code === sourceLang) ? sourceLang : draft.language })), {
        work: () => Work.Idle(),
        status: () => (segments.length ? "Review and edit the script below." : "No speech detected. Import subtitles to provide a script."),
      }),
    }),
    ChoseSubtitles: ({ file }) =>
      !editable(model) || Option.isNone(file) ? { model } : { model: start(model, Work.Importing()), commands: [ImportSubtitles({ jobId: Option.getOrThrow(model.draft).jobId, file: file.value })] },
    SucceededImport: ({ segments }) => ({ model: modifyFields(changeDraft(model, (draft) => scriptChanged(draft, segments)), { work: () => Work.Idle(), status: () => "Subtitles imported." }) }),

    ClickedStartAnother: () =>
      busy(model) || Option.exists(model.draft, (draft) => !!draft.taskId) ? { model } : { model: modifyFields(model, { draft: () => Option.none(), file: () => Option.none(), status: () => "" }) },
    ClickedCancelJob: () => {
      if (busy(model) || Option.isNone(model.draft) || !model.draft.value.taskId) return { model };
      return { model: start(model, Work.CancellingJob()), commands: [CancelJob({ jobId: model.draft.value.jobId, taskId: model.draft.value.taskId })] };
    },
    SucceededCancelJob: () => ({
      model: modifyFields(changeDraft(model, (draft) => ({ ...draft, taskId: undefined, stage: "ready", renderedLanguage: undefined })), { work: () => Work.Idle(), status: () => "Job cancelled." }),
    }),

    ChangedLanguage: ({ language }) => (editable(model) ? { model: changeDraft(model, (draft) => ({ ...draft, language })) } : { model }),
    ChangedProfile: ({ profile }) => (editable(model) ? { model: changeDraft(model, (draft) => ({ ...draft, profile })) } : { model }),
    ChangedProvider: ({ provider }) => ({ model: modifyFields(model, { provider: () => provider }) }),
    ClickedTranslate: () => {
      if (!editable(model) || model.provider === "manual") return { model };
      const draft = Option.getOrThrow(model.draft);
      return { model: start(model, Work.Translating(), "Translating script…"), commands: [TranslateScript({ jobId: draft.jobId, language: draft.language, provider: model.provider, segments: draft.segments })] };
    },
    SucceededTranslate: ({ segments }) => ({ model: modifyFields(changeDraft(model, (draft) => scriptChanged(draft, segments)), { work: () => Work.Idle(), status: () => "Translation ready for review." }) }),
    ChangedLine: ({ index, text }) =>
      editable(model) ? { model: changeDraft(model, (draft) => scriptChanged(draft, draft.segments.map((s, i) => (i === index ? { ...s, text } : s)))) } : { model },

    ClickedRender: () => {
      if (!editable(model)) return { model };
      const draft = Option.getOrThrow(model.draft);
      if (!draft.profile || !draft.segments.some((s) => s.text.trim())) return { model };
      return { model: start(model, Work.StartingRender(), "Starting dub render…"), commands: [StartRender({ jobId: draft.jobId, segments: draft.segments, profile: draft.profile, language: draft.language })] };
    },
    SucceededStartRender: ({ taskId, language }) =>
      ({ model: follow(changeDraft(model, (draft) => ({ ...draft, taskId, stage: "rendering", renderedLanguage: language })), taskId, "done") }),

    FailedWork: ({ error }) => ({ model: modifyFields(model, { work: () => Work.Idle(), status: () => "", error: () => error }) }),
    ToggledPreserve: ({ preserve }) => ({ model: modifyFields(model, { preserve: () => preserve }) }),
  });

/** Every change to the draft (once it has been read) is saved. */
export function update(model: Model, message: Message): Return {
  const next = step(model, message);
  const changed = next.model.restored && model.restored && next.model.draft !== model.draft;
  return changed ? { model: next.model, commands: [...(next.commands ?? []), SaveDraft({ draft: next.model.draft })] } : next;
}
