/**
 * MODEL and MESSAGES for the sign-in screen (/auth), a child program of the Foldkit shell.
 * Schemas only, so Node can import it.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";

/** Asking for a magic link: typing the address, waiting for the server, or sent. */
export const Phase = defineTaggedUnion({
  Editing: {},
  Sending: {},
  Sent: {},
});
export type Phase = typeof Phase.Type;

export const Model = Schema.Struct({
  email: Schema.String,
  phase: Phase,
  /** The app's own server handles sign-in. Without it the screen is a local demo. */
  builtInProxy: Schema.Boolean,
});
export type Model = typeof Model.Type;

export const Flags = Schema.Struct({ email: Schema.String, builtInProxy: Schema.Boolean });
export type Flags = typeof Flags.Type;

export const Message = defineMessageUnion({
  // The user
  ChangedEmail: { email: Schema.String },
  SubmittedEmail: {},
  ClickedGoogle: {},
  ClickedOpenLocally: {},
  ClickedContinueWithout: {},

  // Commands
  SucceededSendLink: {},
  FailedSendLink: { error: Schema.String },
  CompletedStartGoogle: {},
  CompletedSignInLocally: {},
  CompletedNavigate: {},
  CompletedShowToast: {},
});
export type Message = typeof Message.Type;
