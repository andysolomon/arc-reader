/**
 * MODEL and MESSAGES for the passage to read while recording a voice: a short passage from a
 * current NPR story, with a button for another. A child program of the tools that record.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";

export const Script = Schema.Struct({ text: Schema.String, title: Schema.String, url: Schema.String });
export type Script = typeof Script.Type;

export const Model = Schema.Struct({
  script: Schema.Option(Script),
  loading: Schema.Boolean,
  failed: Schema.Boolean,
  /** Numbers each ask, so a late answer to an old one is dropped. */
  asked: Schema.Number,
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  ClickedAnother: {},
  SucceededLoadScript: { asked: Schema.Number, script: Script },
  FailedLoadScript: { asked: Schema.Number },
});
export type Message = typeof Message.Type;
