/**
 * MODEL and MESSAGES for Studio's Clone and Design tools: a new voice from a recording, or from a
 * description VoiceStudio interprets. A child program of Studio's frame.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";
import { Avatar, AudioFile, Chosen, Mic } from "../rerecord/model";
import * as Script from "../script/model";

export { Avatar, AudioFile, Chosen, Mic };

/** What VoiceStudio made of a description, and how the app explains it. */
export const Design = Schema.Struct({
  attrs: Schema.Record(Schema.String, Schema.String),
  instruct: Schema.String,
  heard: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  ignored: Schema.Array(Schema.String),
});
export type Design = typeof Design.Type;

export const Saved = Schema.Struct({ id: Schema.String, name: Schema.String });

/** The one thing the tool does at a time. */
export const Work = defineTaggedUnion({ Idle: {}, Interpreting: {}, Saving: {} });

export const Model = Schema.Struct({
  mode: Schema.Literals(["clone", "design"]),
  name: Schema.String,
  // Clone
  chosen: Schema.Option(Chosen),
  files: Schema.Number,
  reference: Schema.String,
  filled: Schema.String,
  script: Script.Model,
  mic: Mic,
  takes: Schema.Number,
  micError: Schema.String,
  // Design
  description: Schema.String,
  design: Schema.Option(Design),
  // Saving. A saved voice stays saved until something changes: a second save would make a duplicate.
  work: Work,
  saved: Schema.Option(Saved),
  savedAvatar: Schema.Option(Avatar),
  status: Schema.String,
  error: Schema.String,
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  // The user
  ChangedName: { name: Schema.String },
  ChoseFile: { file: Schema.Option(AudioFile) },
  ChangedReference: { reference: Schema.String },
  ClickedRecord: {},
  ClickedStopRecording: {},
  ChangedDescription: { description: Schema.String },
  ClickedInterpret: {},
  ClickedSave: {},

  // The microphone
  AcquiredMic: { take: Schema.Number },
  FailedAcquireMic: { error: Schema.String },
  ReleasedMic: {},
  TickedRecording: { take: Schema.Number },
  FailedRecording: { take: Schema.Number },

  // The voice list
  ChangedSavedAvatar: { avatar: Schema.Option(Avatar) },

  // Commands
  RecordedTake: { take: Schema.Number, file: AudioFile },
  FailedFinishRecording: { take: Schema.Number },
  SucceededInterpret: { design: Design },
  FailedInterpret: { error: Schema.String },
  SucceededSave: { saved: Saved },
  FailedSave: { error: Schema.String },

  // Mounts
  CompletedPreview: {},

  // The passage card
  GotScriptMessage: { message: Script.Message },
});
export type Message = typeof Message.Type;
