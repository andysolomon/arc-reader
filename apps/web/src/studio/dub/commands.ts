/**
 * COMMANDS for Dub. Each ends in a Message, including when it fails; the ones the user can stop
 * waiting for are interruptible, which aborts their request.
 */
import { Effect, Option, Schema } from "effect";
import { Command } from "foldkit";
import { STUDIO_TIMEOUT, idPath, jsonBody, studioJson, type Profile, type Segment as StudioSegment } from "../../lib/studio";
import { Draft, LANGUAGES, Message, Segment, VideoFile } from "./model";

/** Where the draft is kept, as the React tool kept it. */
export const DRAFT_KEY = "readaloud:dub-draft:v1";

const said = (error: unknown) => (error instanceof Error && error.message ? error.message : "Something went wrong.");
const failed = (error: unknown) => Effect.succeed(Message.FailedWork({ error: said(error) }));

/** The draft as stored, or none when there is none or it isn't a draft. */
export function draftFrom(stored: string | null): Option.Option<Draft> {
  try {
    const draft = JSON.parse(stored || "null") as Draft | null;
    return draft && typeof draft.jobId === "string" && Array.isArray(draft.segments) ? Option.some(draft) : Option.none();
  } catch { return Option.none(); }
}

/** Each line's id, as VoiceStudio expects it back. */
export const segmentIds = (segments: ReadonlyArray<Segment>) => segments.map((segment, i) => String(segment.id ?? `seg_${i}`));

export const LoadDraft = Command.define("LoadDubDraft", {
  messages: [Message.LoadedDraft],
  execute: Effect.sync(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem(DRAFT_KEY); } catch { /* No storage: start afresh. */ }
    return Message.LoadedDraft({ draft: draftFrom(stored) });
  }),
});

export const SaveDraft = Command.define("SaveDubDraft", {
  args: { draft: Schema.Option(Draft) },
  messages: [Message.SavedDraft],
  execute: ({ draft }) => Effect.sync(() => {
    try {
      Option.match(draft, { onNone: () => localStorage.removeItem(DRAFT_KEY), onSome: (d) => localStorage.setItem(DRAFT_KEY, JSON.stringify(d)) });
      return Message.SavedDraft({ kept: true });
    } catch { return Message.SavedDraft({ kept: false }); }
  }),
});

export const LoadSavedVoices = Command.define("LoadSavedVoices", {
  messages: [Message.SucceededLoadProfiles, Message.FailedLoadProfiles],
  execute: Effect.tryPromise({ try: (signal) => studioJson<Profile[]>("/profiles", { signal, timeoutMs: STUDIO_TIMEOUT.read }), catch: said }).pipe(
    Effect.map((profiles) => Message.SucceededLoadProfiles({ profiles: profiles.map(({ id, name }) => ({ id, name })) })),
    Effect.catch((error) => Effect.succeed(Message.FailedLoadProfiles({ error }))),
  ),
});

export const UploadVideo = Command.define("UploadVideo", {
  args: { file: VideoFile },
  messages: [Message.SucceededUpload, Message.FailedWork],
  interrupt: true,
  execute: ({ file }) =>
    Effect.tryPromise({
      try: (signal) => { const body = new FormData(); body.set("video", file); return studioJson<{ job_id: string; task_id: string }>("/dub/upload", { method: "POST", body, signal, timeoutMs: STUDIO_TIMEOUT.long }); },
      catch: said,
    }).pipe(Effect.map((job) => Message.SucceededUpload({ jobId: job.job_id, taskId: job.task_id, filename: file.name })), Effect.catch(failed)),
});

const segmentsOf = (segments: ReadonlyArray<StudioSegment>) => segments.map(({ id, start, end, text, speaker }) => ({ start, end, text, ...(id !== undefined ? { id } : {}), ...(speaker ? { speaker } : {}) }));

export const TranscribeVideo = Command.define("TranscribeVideo", {
  args: { jobId: Schema.String },
  messages: [Message.SucceededTranscribe, Message.FailedWork],
  interrupt: true,
  execute: ({ jobId }) =>
    Effect.tryPromise({ try: (signal) => studioJson<{ segments: StudioSegment[]; source_lang?: string }>(`/dub/transcribe/${idPath(jobId)}`, { method: "POST", signal, timeoutMs: STUDIO_TIMEOUT.long }), catch: said }).pipe(
      Effect.map((result) => Message.SucceededTranscribe({ segments: segmentsOf(result.segments), sourceLang: result.source_lang ?? "" })),
      Effect.catch(failed),
    ),
});

export const ImportSubtitles = Command.define("ImportSubtitles", {
  args: { jobId: Schema.String, file: VideoFile },
  messages: [Message.SucceededImport, Message.FailedWork],
  interrupt: true,
  execute: ({ jobId, file }) =>
    Effect.tryPromise({
      try: (signal) => { const body = new FormData(); body.set("file", file); return studioJson<{ segments: StudioSegment[] }>(`/dub/import-srt/${idPath(jobId)}`, { method: "POST", body, signal, timeoutMs: STUDIO_TIMEOUT.work }); },
      catch: said,
    }).pipe(Effect.map((result) => Message.SucceededImport({ segments: segmentsOf(result.segments) })), Effect.catch(failed)),
});

/** Translate the script; the original is kept unless every line comes back translated. */
export const TranslateScript = Command.define("TranslateScript", {
  args: { jobId: Schema.String, language: Schema.String, provider: Schema.String, segments: Schema.Array(Segment) },
  messages: [Message.SucceededTranslate, Message.FailedWork],
  interrupt: true,
  execute: ({ jobId, language, provider, segments }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const ids = segmentIds(segments);
        const result = await studioJson<{ translated: { id: string; text: string; error?: string }[] }>("/dub/translate", {
          ...jsonBody({ job_id: jobId, target_lang: language, provider, segments: segments.map((s, i) => ({ ...s, id: ids[i] })) }), signal, timeoutMs: STUDIO_TIMEOUT.work,
        });
        const error = result.translated.find((s) => s.error);
        if (error) throw new Error(`Translation failed: ${error.error}`);
        const translated = new Map(result.translated.map((s) => [s.id, s.text]));
        if (ids.some((id) => !translated.has(id))) throw new Error("Translation returned an incomplete script. Your original script has been kept.");
        return segments.map((s, i) => ({ ...s, text: translated.get(ids[i]!)! }));
      },
      catch: said,
    }).pipe(Effect.map((translated) => Message.SucceededTranslate({ segments: translated })), Effect.catch(failed)),
});

/** Start rendering the dub with one saved voice for every line. */
export const StartRender = Command.define("StartRender", {
  args: { jobId: Schema.String, segments: Schema.Array(Segment), profile: Schema.String, language: Schema.String },
  messages: [Message.SucceededStartRender, Message.FailedWork],
  interrupt: true,
  execute: ({ jobId, segments, profile, language }) =>
    Effect.tryPromise({
      try: (signal) => studioJson<{ task_id: string }>(`/dub/generate/${idPath(jobId)}`, {
        ...jsonBody({
          segments: segments.map((s) => ({ ...s, profile_id: profile })), segment_ids: segmentIds(segments),
          language: LANGUAGES.find(([code]) => code === language)?.[1], language_code: language, timing_strategy: "strict_slot",
        }),
        signal, timeoutMs: STUDIO_TIMEOUT.work,
      }),
      catch: said,
    }).pipe(Effect.map((result) => Message.SucceededStartRender({ taskId: result.task_id, language })), Effect.catch(failed)),
});

/** Stop the server's task and abandon the job's render. */
export const CancelJob = Command.define("CancelDubJob", {
  args: { jobId: Schema.String, taskId: Schema.String },
  messages: [Message.SucceededCancelJob, Message.FailedWork],
  interrupt: true,
  execute: ({ jobId, taskId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        await studioJson(`/tasks/cancel/${idPath(taskId)}`, { method: "POST", signal, timeoutMs: STUDIO_TIMEOUT.read });
        await studioJson(`/dub/abort/${idPath(jobId)}`, { method: "POST", signal, timeoutMs: STUDIO_TIMEOUT.read });
      },
      catch: said,
    }).pipe(Effect.as(Message.SucceededCancelJob()), Effect.catch(failed)),
});
