import { Effect, Option, Schema } from "effect";
import { Command } from "foldkit";
import { nprReadingScript } from "@readaloud/practice/readingScript";
import { Message } from "./model";

/** A passage from a current NPR story, not the one in `avoid`. */
export const LoadScript = Command.define("LoadScript", {
  args: { asked: Schema.Number, avoid: Schema.Option(Schema.String) },
  messages: [Message.SucceededLoadScript, Message.FailedLoadScript],
  execute: ({ asked, avoid }) =>
    Effect.tryPromise((signal) => nprReadingScript({ avoid: Option.getOrUndefined(avoid), signal })).pipe(
      Effect.map(({ text, title, url }) => Message.SucceededLoadScript({ asked, script: { text, title, url } })),
      Effect.catch(() => Effect.succeed(Message.FailedLoadScript({ asked }))),
    ),
});
