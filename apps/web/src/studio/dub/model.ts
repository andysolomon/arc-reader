/**
 * MODEL and MESSAGES for Studio's Dub tool: upload a video, get or import its timed script,
 * choose a saved voice and a language, and render a new audio track. The draft is kept in this
 * browser, so a reload resumes it. A child program of Studio's frame.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";

export const LANGUAGES: ReadonlyArray<readonly [code: string, name: string]> = [
  ["en", "English"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["it", "Italian"],
  ["pt", "Portuguese"], ["ja", "Japanese"], ["zh", "Chinese"], ["hi", "Hindi"], ["ar", "Arabic"],
];

export const Segment = Schema.Struct({
  id: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  start: Schema.Number,
  end: Schema.Number,
  text: Schema.String,
  speaker: Schema.optional(Schema.String),
});
export type Segment = typeof Segment.Type;

export const Stage = Schema.Literals(["preparing", "ready", "rendering", "done"]);

/** The dub in progress, as this browser keeps it (localStorage, the form the React tool wrote). */
export const Draft = Schema.Struct({
  jobId: Schema.String,
  filename: Schema.String,
  segments: Schema.Array(Segment),
  /** A server task being followed: preparing the video, or rendering the dub. */
  taskId: Schema.optional(Schema.String),
  stage: Stage,
  language: Schema.String,
  renderedLanguage: Schema.optional(Schema.String),
  profile: Schema.String,
});
export type Draft = typeof Draft.Type;

export const SavedVoice = Schema.Struct({ id: Schema.String, name: Schema.String });

export const Profiles = defineTaggedUnion({
  Loading: {},
  Loaded: { profiles: Schema.Array(SavedVoice) },
  Failed: { error: Schema.String },
});

/** The one thing the tool does at a time. Following a task streams its progress (subscriptions.ts). */
export const Work = defineTaggedUnion({
  Idle: {},
  Uploading: {},
  Following: { taskId: Schema.String, terminal: Schema.Literals(["ready", "done"]) },
  Transcribing: {},
  Importing: {},
  Translating: {},
  StartingRender: {},
  CancellingJob: {},
});
export type Work = typeof Work.Type;

export const VideoFile = Schema.instanceOf(File);

export const Model = Schema.Struct({
  /** The saved draft has been read. Until then the tool shows nothing it would have to take back. */
  restored: Schema.Boolean,
  draft: Schema.Option(Draft),
  file: Schema.Option(VideoFile),
  profiles: Profiles,
  provider: Schema.Literals(["manual", "google"]),
  preserve: Schema.Boolean,
  storageError: Schema.String,
  work: Work,
  status: Schema.String,
  error: Schema.String,
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  // The user
  ChoseVideo: { file: Schema.Option(VideoFile) },
  ClickedUpload: {},
  ClickedResume: {},
  ClickedTranscribe: {},
  ClickedStartAnother: {},
  ClickedStopWaiting: {},
  ClickedCancelJob: {},
  ChoseSubtitles: { file: Schema.Option(VideoFile) },
  ChangedLanguage: { language: Schema.String },
  ChangedProfile: { profile: Schema.String },
  ChangedProvider: { provider: Schema.Literals(["manual", "google"]) },
  ClickedTranslate: {},
  ChangedLine: { index: Schema.Number, text: Schema.String },
  ClickedRender: {},
  ToggledPreserve: { preserve: Schema.Boolean },

  // The task being followed
  ProgressedTask: { taskId: Schema.String, status: Schema.String },
  FinishedTask: { taskId: Schema.String },
  FailedTask: { taskId: Schema.String, error: Schema.String },

  // Commands
  LoadedDraft: { draft: Schema.Option(Draft) },
  SavedDraft: { kept: Schema.Boolean },
  SucceededLoadProfiles: { profiles: Schema.Array(SavedVoice) },
  FailedLoadProfiles: { error: Schema.String },
  SucceededUpload: { jobId: Schema.String, taskId: Schema.String, filename: Schema.String },
  SucceededTranscribe: { segments: Schema.Array(Segment), sourceLang: Schema.String },
  SucceededImport: { segments: Schema.Array(Segment) },
  SucceededTranslate: { segments: Schema.Array(Segment) },
  SucceededStartRender: { taskId: Schema.String, language: Schema.String },
  SucceededCancelJob: {},
  FailedWork: { error: Schema.String },
  CompletedStop: {},
});
export type Message = typeof Message.Type;
