/**
 * COMMANDS for the sign-in screen. Each ends in a Message, including when it fails.
 */
import { Effect, Schema } from "effect";
import { Command } from "foldkit";
import { request } from "@readaloud/practice/request";
import { API_BASE } from "../engine/providers";
import { navigate } from "../shell/history";
import { useSettings } from "../state/settings";
import { toast } from "../state/toast";
import { Message } from "./model";

/** How long the sign-in service may take to answer. */
const SEND_TIMEOUT_MS = 15_000;

/** Ask the app's server to email a sign-in link to `email`. */
export const SendMagicLink = Command.define("SendMagicLink", {
  args: { email: Schema.String },
  messages: [Message.SucceededSendLink, Message.FailedSendLink],
  execute: ({ email }) =>
    Effect.tryPromise({
      try: async () => {
        const response = await request(`${API_BASE}/auth/magic-link`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }), timeoutMs: SEND_TIMEOUT_MS,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
      },
      catch: (error) => (error instanceof Error ? error.message : "unreachable"),
    }).pipe(
      Effect.as(Message.SucceededSendLink()),
      Effect.catch((error) => Effect.succeed(Message.FailedSendLink({ error }))),
    ),
});

/** Leave for Google's sign-in, which comes back to this app. */
export const StartGoogle = Command.define("StartGoogle", {
  messages: [Message.CompletedStartGoogle],
  execute: Effect.sync(() => {
    window.location.assign(`${API_BASE}/auth/google?redirect=${encodeURIComponent(window.location.origin)}`);
    return Message.CompletedStartGoogle();
  }),
});

/** Without a sign-in service: keep the address as signed in, on this device only, and open the app. */
export const SignInLocally = Command.define("SignInLocally", {
  args: { email: Schema.String },
  messages: [Message.CompletedSignInLocally],
  execute: ({ email }) => Effect.sync(() => {
    useSettings.getState().set("email", email);
    navigate("/");
    toast("Signed in (local demo)");
    return Message.CompletedSignInLocally();
  }),
});

export const Navigate = Command.define("Navigate", {
  args: { path: Schema.String },
  messages: [Message.CompletedNavigate],
  execute: ({ path }) => Effect.sync(() => { navigate(path); return Message.CompletedNavigate(); }),
});

export const ShowToast = Command.define("ShowToast", {
  args: { message: Schema.String },
  messages: [Message.CompletedShowToast],
  execute: ({ message }) => Effect.sync(() => { toast(message); return Message.CompletedShowToast(); }),
});
