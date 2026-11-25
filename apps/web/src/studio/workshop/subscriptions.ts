/**
 * SUBSCRIPTIONS and the MICROPHONE for Clone: the microphone while a sample is recorded, and the
 * saved voice's portrait once the voice list has it.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { ManagedResource, Subscription } from "foldkit";
import { acquireMic, releaseMic } from "@readaloud/practice/mic";
import { emitting } from "@readaloud/practice/streams";
import { listening } from "../../shell/listen";
import { useAvatars } from "../../state/avatars";
import { useVoices } from "../../state/voices";
import { avatarOf, sameAvatar } from "../rerecord/subscriptions";
import type { Avatar } from "../rerecord/model";
import { WorkshopMic, type WorkshopMicService } from "./commands";
import { Message, type Model } from "./model";

export const subscriptions = Subscription.make<Model, Message, WorkshopMicService>()((entry) => ({
  workshopSavedAvatar: entry(
    { id: Schema.Option(Schema.String) },
    {
      modelToDependencies: (model) => ({ id: Option.map(model.saved, (saved) => saved.id) }),
      dependenciesToStream: ({ id: saved }) =>
        Option.match(saved, {
          onNone: () => Stream.empty,
          onSome: (id) =>
            listening<Message>((emit) => {
              let last: Option.Option<Avatar> | null = null;
              const check = () => {
                const next = avatarOf(id);
                if (last && sameAvatar(last, next)) return;
                last = next;
                emit(Message.ChangedSavedAvatar({ avatar: next }));
              };
              const stops = [useVoices.subscribe(check), useAvatars.subscribe(check)];
              check();
              return () => { for (const stop of stops) stop(); };
            }),
        }),
    },
  ),
  workshopRecording: entry(
    { take: Schema.Option(Schema.Number) },
    {
      modelToDependencies: (model) => ({ take: model.mic._tag === "Recording" ? Option.some(model.mic.take) : Option.none<number>() }),
      dependenciesToStream: ({ take: recording }) =>
        Option.match(recording, {
          onNone: () => Stream.empty,
          onSome: (take) =>
            Stream.mergeAll([
              Stream.tick("1 second").pipe(Stream.drop(1), Stream.map(() => Message.TickedRecording({ take }))),
              emitting<Message, WorkshopMicService>((emit) =>
                Effect.gen(function* () {
                  const mic = yield* WorkshopMic.get;
                  yield* Effect.acquireRelease(Effect.sync(() => mic.onError(() => emit(Message.FailedRecording({ take })))), (stop) => Effect.sync(stop));
                  return yield* Effect.never;
                }).pipe(Effect.catch(() => Effect.void))),
            ], { concurrency: "unbounded" }),
        }),
    },
  ),
}));

export const managedResources = ManagedResource.make<Model, Message>()((entry) => ({
  workshopMic: entry(Schema.Option(Schema.Struct({ take: Schema.Number })), {
    resource: WorkshopMic,
    modelToMaybeRequirements: (model) => (model.mic._tag === "Idle" ? Option.none() : Option.some({ take: model.mic.take })),
    acquire: ({ take }) => acquireMic({ take, meter: false, capture: false }),
    release: releaseMic,
    onAcquired: (mic) => Message.AcquiredMic({ take: mic.take }),
    onAcquireError: (error) => Message.FailedAcquireMic({ error: typeof error === "string" ? error : "Microphone unavailable." }),
    onReleased: () => Message.ReleasedMic(),
  }),
}));
