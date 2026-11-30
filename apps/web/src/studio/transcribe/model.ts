/**
 * MODEL and MESSAGES for Studio's Transcribe and Dictate tools, a child program of Studio's
 * frame. Transcribe turns a chosen audio or video file into text; Dictate records the microphone
 * first. Schemas only, so Node can import it.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";

export const Segment = Schema.Struct({ start: Schema.Number, end: Schema.Number, text: Schema.String });
export const Transcript = Schema.Struct({ text: Schema.String, segments: Schema.optional(Schema.Array(Segment)) });
export type Transcript = typeof Transcript.Type;

/** An audio or video file, chosen or recorded. */
export const AudioFile = Schema.instanceOf(File);

/** The recording or file to transcribe, numbered so each new one gets its own preview. */
export const Chosen = Schema.Struct({ id: Schema.Number, file: AudioFile });
export type Chosen = typeof Chosen.Type;

/** The microphone, for Dictate. `take` numbers each recording, so a late answer for an old one is dropped. */
export const Mic = defineTaggedUnion({
  Idle: {},
  Starting: { take: Schema.Number },
  Recording: { take: Schema.Number, seconds: Schema.Number },
  Finishing: { take: Schema.Number },
});
export type Mic = typeof Mic.Type;

/** The one thing the tool does at a time: transcribing, or saving the text to the Library. */
export const Work = defineTaggedUnion({
  Idle: {},
  Transcribing: { asked: Schema.Number },
  Saving: {},
});
export type Work = typeof Work.Type;

export const Model = Schema.Struct({
  dictate: Schema.Boolean,
  chosen: Schema.Option(Chosen),
  files: Schema.Number,
  mic: Mic,
  takes: Schema.Number,
  micError: Schema.String,
  work: Work,
  asked: Schema.Number,
  status: Schema.String,
  error: Schema.String,
  result: Schema.Option(Transcript),
  text: Schema.String,
  /** The text was edited, so the timed subtitles no longer match it. */
  dirty: Schema.Boolean,
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  // The user
  ChoseFile: { file: Schema.Option(AudioFile) },
  ClickedRecord: {},
  ClickedStopRecording: {},
  ClickedTranscribe: {},
  ClickedCancel: {},
  ChangedText: { text: Schema.String },
  ClickedSave: {},
  ClickedDownloadText: {},
  ClickedDownloadSubtitles: {},

  // The microphone
  AcquiredMic: { take: Schema.Number },
  FailedAcquireMic: { error: Schema.String },
  ReleasedMic: {},
  TickedRecording: { take: Schema.Number },
  FailedRecording: { take: Schema.Number },

  // Commands
  RecordedTake: { take: Schema.Number, file: AudioFile },
  FailedFinishRecording: { take: Schema.Number },
  SucceededTranscribe: { asked: Schema.Number, transcript: Transcript },
  FailedTranscribe: { asked: Schema.Number, error: Schema.String },
  CompletedCancelTranscribe: {},
  SucceededSave: {},
  FailedSave: { error: Schema.String },
  CompletedDownload: {},

  // Mounts
  CompletedPreview: {},
});
export type Message = typeof Message.Type;
