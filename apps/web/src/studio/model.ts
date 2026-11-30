/**
 * MODEL and MESSAGES for the Studio screen's frame (/studio and /studio/:tool), a child program
 * of the Foldkit shell: the header, what VoiceStudio is ready for, and the tool tabs. The tools
 * themselves are still React, drawn into a slot the frame leaves for them. Schemas only.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";
import * as Dub from "./dub/model";
import * as Gallery from "./gallery/model";
import * as Rerecord from "./rerecord/model";
import * as Terms from "./terms/model";
import * as Workshop from "./workshop/model";
import * as Transcribe from "./transcribe/model";

/** One capability VoiceStudio has or lacks. */
export const Check = Schema.Struct({ label: Schema.String, value: Schema.String, ok: Schema.Boolean });
export type Check = typeof Check.Type;

/** Asking VoiceStudio what it is ready for. `asked` numbers each ask, so a late answer to an old one is dropped. */
export const Readiness = defineTaggedUnion({
  Checking: { asked: Schema.Number },
  Ready: { asked: Schema.Number, checks: Schema.Array(Check) },
  Unavailable: { asked: Schema.Number, error: Schema.String },
});
export type Readiness = typeof Readiness.Type;

export const Model = Schema.Struct({
  readiness: Readiness,
  /** A touch screen gets bigger buttons. */
  touch: Schema.Boolean,
  /** The voice models' licences, which must be accepted before VoiceStudio generates voices. */
  terms: Terms.Model,
  /** Transcribe or Dictate, while one is open. The other tools are still React. */
  tool: Schema.Option(Transcribe.Model),
  /** Re-record, while a saved clone's recording is being replaced. */
  rerecord: Schema.Option(Rerecord.Model),
  /** Clone or Design, while one is open (Clone without a voice to re-record). */
  workshop: Schema.Option(Workshop.Model),
  /** Dub, while it is open. */
  dub: Schema.Option(Dub.Model),
  /** The voice gallery, while it is open. */
  gallery: Schema.Option(Gallery.Model),
});
export type Model = typeof Model.Type;

export const Flags = Schema.Struct({ touch: Schema.Boolean, tool: Schema.String, search: Schema.String });
export type Flags = typeof Flags.Type;

export const Message = defineMessageUnion({
  // The user
  ClickedRefresh: {},


  // The open tool
  GotTranscribeMessage: { message: Transcribe.Message },
  GotTermsMessage: { message: Terms.Message },
  GotRerecordMessage: { message: Rerecord.Message },
  GotWorkshopMessage: { message: Workshop.Message },
  GotDubMessage: { message: Dub.Message },
  GotGalleryMessage: { message: Gallery.Message },

  // Commands
  SucceededCheckReadiness: { asked: Schema.Number, checks: Schema.Array(Check) },
  FailedCheckReadiness: { asked: Schema.Number, error: Schema.String },
});
export type Message = typeof Message.Type;
