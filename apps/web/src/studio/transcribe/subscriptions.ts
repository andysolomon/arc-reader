/**
 * SUBSCRIPTIONS and the MICROPHONE for Dictate: the microphone is open exactly while the Model's
 * `mic` is not Idle, and while it records, its seconds count up and a failing recorder is heard.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { ManagedResource, Subscription } from "foldkit";
import { acquireMic, releaseMic } from "@readaloud/practice/mic";
import { emitting } from "@readaloud/practice/streams";
import { DictationMic, type DictationMicService } from "./commands";
import { Message, type Model } from "./model";

export const subscriptions = Subscription.make<Model, Message, DictationMicService>()((entry) => ({
  // Named for Dictate: the shell gathers every screen's entries under one set of names.
  dictation: entry(
    { take: Schema.Option(Schema.Number) },
    {
      modelToDependencies: (model) => ({ take: model.mic._tag === "Recording" ? Option.some(model.mic.take) : Option.none<number>() }),
      dependenciesToStream: ({ take: recording }) =>
        Option.match(recording, {
          onNone: () => Stream.empty,
          onSome: (take) =>
            Stream.mergeAll([
              Stream.tick("1 second").pipe(Stream.drop(1), Stream.map(() => Message.TickedRecording({ take }))),
              emitting<Message, DictationMicService>((emit) =>
                Effect.gen(function* () {
                  const mic = yield* DictationMic.get;
                  yield* Effect.acquireRelease(Effect.sync(() => mic.onError(() => emit(Message.FailedRecording({ take })))), (stop) => Effect.sync(stop));
                  return yield* Effect.never;
                }).pipe(Effect.catch(() => Effect.void))),
            ], { concurrency: "unbounded" }),
        }),
    },
  ),
}));

export const managedResources = ManagedResource.make<Model, Message>()((entry) => ({
  dictationMic: entry(Schema.Option(Schema.Struct({ take: Schema.Number })), {
    resource: DictationMic,
    modelToMaybeRequirements: (model) => (model.mic._tag === "Idle" ? Option.none() : Option.some({ take: model.mic.take })),
    acquire: ({ take }) => acquireMic({ take, meter: false, capture: false }),
    release: releaseMic,
    onAcquired: (mic) => Message.AcquiredMic({ take: mic.take }),
    onAcquireError: (error) => Message.FailedAcquireMic({ error: typeof error === "string" ? error : "Microphone unavailable." }),
    onReleased: () => Message.ReleasedMic(),
  }),
}));
