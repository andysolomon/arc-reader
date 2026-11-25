/**
 * MODEL and MESSAGES for Re-record: replacing a saved clone's reference recording, reached from
 * Voices as /studio/clone?voice=<id>. The voice keeps its id, so documents set to it keep it.
 * A child program of Studio's frame.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";
import * as Script from "../script/model";

export const Profile = Schema.Struct({ name: Schema.String, kind: Schema.Literals(["clone", "design"]) });
export type Profile = typeof Profile.Type;

export const Loading = defineTaggedUnion({
  Loading: {},
  Loaded: { profile: Profile },
  Failed: { error: Schema.String },
});

/** What the voice's portrait is drawn from, as the voice list knows it. */
export const PortraitVoice = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  hue: Schema.NullOr(Schema.Number),
  engine: Schema.optional(Schema.String),
  tags: Schema.optional(Schema.Array(Schema.String)),
  kind: Schema.optional(Schema.Literals(["preset", "profile", "local"])),
  description: Schema.optional(Schema.String),
  gender: Schema.optional(Schema.NullOr(Schema.String)),
  age: Schema.optional(Schema.NullOr(Schema.String)),
  archetype: Schema.optional(Schema.String),
});
export type PortraitVoice = typeof PortraitVoice.Type;

export const Avatar = Schema.Struct({ voice: PortraitVoice, image: Schema.NullOr(Schema.String) });
export type Avatar = typeof Avatar.Type;

export const AudioFile = Schema.instanceOf(File);
export const Chosen = Schema.Struct({ id: Schema.Number, file: AudioFile });

export const Mic = defineTaggedUnion({
  Idle: {},
  Starting: { take: Schema.Number },
  Recording: { take: Schema.Number, seconds: Schema.Number },
  Finishing: { take: Schema.Number },
});
export type Mic = typeof Mic.Type;

export const Model = Schema.Struct({
  id: Schema.String,
  loading: Loading,
  /** The voice's portrait, once the voice list has it. */
  avatar: Schema.Option(Avatar),
  name: Schema.String,
  chosen: Schema.Option(Chosen),
  files: Schema.Number,
  /** The words spoken in the sample; blank asks VoiceStudio to transcribe it. */
  reference: Schema.String,
  /** The passage the reference was filled in from, while it still holds it untouched. */
  filled: Schema.String,
  script: Script.Model,
  mic: Mic,
  takes: Schema.Number,
  micError: Schema.String,
  saving: Schema.Boolean,
  saved: Schema.Boolean,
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
  ClickedSave: {},

  // The microphone
  AcquiredMic: { take: Schema.Number },
  FailedAcquireMic: { error: Schema.String },
  ReleasedMic: {},
  TickedRecording: { take: Schema.Number },
  FailedRecording: { take: Schema.Number },

  // The voice list
  ChangedAvatar: { avatar: Schema.Option(Avatar) },

  // Commands
  SucceededLoadProfile: { profile: Profile },
  FailedLoadProfile: { error: Schema.String },
  RecordedTake: { take: Schema.Number, file: AudioFile },
  FailedFinishRecording: { take: Schema.Number },
  SucceededRerecord: { profile: Profile },
  FailedRerecord: { error: Schema.String },

  // Mounts
  CompletedPreview: {},

  // The passage card
  GotScriptMessage: { message: Script.Message },
});
export type Message = typeof Message.Type;
