/**
 * MODEL and MESSAGES for Settings → Storage: what ReadAloud keeps on this device, how much audio
 * it may keep, giving the space back, and loading audio back from a file saved with Save audio.
 * A child program of the Settings page. Schemas only.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";

export const AudioUsage = Schema.Struct({ clips: Schema.Number, bytes: Schema.Number });
export const Device = Schema.Struct({ used: Schema.optional(Schema.Number), allowed: Schema.optional(Schema.Number), kept: Schema.optional(Schema.Boolean) });
export type Device = typeof Device.Type;
/** How much downloaded audio to keep: gigabytes, or "max". */
export const Choice = Schema.Union([Schema.Number, Schema.String]);

/** What a backup file holds, as the dialog shows it. */
export const FileSummary = Schema.Struct({ title: Schema.String, voices: Schema.Array(Schema.String), clips: Schema.Number, createdAt: Schema.Number });
/** What loading it would add here. */
export const PlanSummary = Schema.Struct({ clips: Schema.Number, bytes: Schema.Number, present: Schema.Number, known: Schema.Number, documents: Schema.Number, firstTitles: Schema.Array(Schema.String) });

/** An opened backup ready to load. The backup and its plan are live objects the import needs, kept as they are. */
export const Opened = Schema.Struct({
  backup: Schema.Unknown,
  plan: Schema.Unknown,
  file: FileSummary,
  summary: PlanSummary,
  addDocuments: Schema.Boolean,
  /** The audio already here, and the most this device keeps. */
  room: Schema.Option(Schema.Struct({ used: Schema.Number, limit: Schema.Number })),
  /** Loading in progress: passages done of all. `job` numbers each load, so a stopped one's messages are dropped. */
  loading: Schema.Option(Schema.Struct({ job: Schema.Number, done: Schema.Number, total: Schema.Number })),
});
export type Opened = typeof Opened.Type;

export const Dialog = defineTaggedUnion({ Closed: {}, ConfirmRemove: {}, Shrink: { choice: Choice } });

export const Model = Schema.Struct({
  /** None while measuring. */
  audio: Schema.Option(AudioUsage),
  device: Device,
  choice: Choice,
  /** Paid voices are set up, so audio made again is billed again. */
  paid: Schema.Boolean,
  native: Schema.Boolean,
  dialog: Dialog,
  removing: Schema.Boolean,
  asking: Schema.Boolean,
  reading: Schema.Boolean,
  opened: Schema.Option(Opened),
  jobs: Schema.Number,
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  // The user
  ClickedRemove: {},
  ClickedConfirmRemove: {},
  ClickedChoice: { choice: Choice },
  ClickedConfirmShrink: {},
  DismissedDialog: {},
  ClickedKeep: {},
  ClickedChooseFile: {},
  ChoseBackup: { file: Schema.Option(Schema.instanceOf(File)) },
  ToggledAddDocuments: {},
  ClickedLoad: {},
  ClickedStopLoad: {},
  ClickedCancelLoad: {},

  // Subscriptions
  ChangedStores: { choice: Choice, paid: Schema.Boolean, native: Schema.Boolean },
  ChangedSavedAudio: {},
  ProgressedLoad: { job: Schema.Number, done: Schema.Number, total: Schema.Number },
  FinishedLoad: { job: Schema.Number, clips: Schema.Number, bytes: Schema.Number, documents: Schema.Number, damaged: Schema.Number },
  FailedLoad: { job: Schema.Number, reason: Schema.Literals(["stopped", "full", "other"]), error: Schema.String },

  // Commands
  Measured: { audio: Schema.Option(AudioUsage), device: Device },
  RemovedAudio: { device: Device },
  FailedRemoveAudio: {},
  KeptStorage: { kept: Schema.Boolean },
  OpenedBackup: { backup: Schema.Unknown, plan: Schema.Unknown, file: FileSummary, summary: PlanSummary },
  FailedOpenBackup: {},
  MeasuredRoom: { used: Schema.Number, limit: Schema.Number },
  CompletedEffect: {},

  // Mounts
  CompletedHoldDialog: {},
});
export type Message = typeof Message.Type;
