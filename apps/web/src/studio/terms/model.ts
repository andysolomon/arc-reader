/**
 * MODEL and MESSAGES for Studio's model terms: the licences of the voice models VoiceStudio uses,
 * which must be accepted before it generates voices. A child program of Studio's frame.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";

/** One model's terms, as VoiceStudio discloses them. Missing details are empty. */
export const Terms = Schema.Struct({
  repo: Schema.String,
  license: Schema.String,
  notes: Schema.String,
  evidenceUrl: Schema.String,
  accepted: Schema.Boolean,
  fingerprint: Schema.String,
  category: Schema.String,
});
export type Terms = typeof Terms.Type;

export const Loading = defineTaggedUnion({
  Loading: {},
  Loaded: { models: Schema.Array(Terms) },
  Failed: { error: Schema.String },
});
export type Loading = typeof Loading.Type;

/** What VoiceStudio says back when a model's terms are accepted. */
export const Acceptance = Schema.Struct({ accepted: Schema.Boolean, fingerprint: Schema.String, category: Schema.String });
export type Acceptance = typeof Acceptance.Type;

export const Model = Schema.Struct({
  loading: Loading,
  open: Schema.Boolean,
  /** The models whose "I have reviewed these terms" box is ticked. */
  checked: Schema.Array(Schema.String),
  /** The model being accepted now; one at a time. */
  accepting: Schema.Option(Schema.String),
  error: Schema.String,
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  // The user
  ClickedToggleTerms: {},
  ToggledReviewed: { repo: Schema.String, checked: Schema.Boolean },
  ClickedAccept: { repo: Schema.String },

  // Commands
  SucceededLoadTerms: { models: Schema.Array(Terms) },
  FailedLoadTerms: { error: Schema.String },
  SucceededAccept: { repo: Schema.String, acceptance: Acceptance },
  FailedAccept: { error: Schema.String },
});
export type Message = typeof Message.Type;
