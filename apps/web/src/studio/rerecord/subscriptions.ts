/**
 * SUBSCRIPTIONS and the MICROPHONE for Re-record: the microphone while a new reference is
 * recorded, and the voice's portrait as the voice list and its pictures change.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { ManagedResource, Subscription } from "foldkit";
import { acquireMic, releaseMic } from "@readaloud/practice/mic";
import { emitting } from "@readaloud/practice/streams";
import { voiceAvatarIdentity } from "@readaloud/ui/portraits";
import { listening } from "../../shell/listen";
import { useAvatars } from "../../state/avatars";
import { useVoices } from "../../state/voices";
import { RerecordMic, type RerecordMicService } from "./commands";
import { Message, type Avatar, type Model } from "./model";

/** The portrait of a saved voice, once the voice list has it. */
export const avatarOf = (id: string): Option.Option<Avatar> => {
  const voice = useVoices.getState().voices.find((v) => v.id === id);
  if (!voice) return Option.none();
  const { name, hue, engine, tags, kind, description, gender, age, archetype } = voice;
  const portrait = { id, name, hue, engine, tags, kind, description, gender, age, archetype };
  return Option.some({ voice: portrait, image: useAvatars.getState().entries[voiceAvatarIdentity(portrait)]?.url ?? null });
};

export const sameAvatar = (a: Option.Option<Avatar>, b: Option.Option<Avatar>) =>
  Option.isNone(a) ? Option.isNone(b) : Option.isSome(b) && JSON.stringify(a.value) === JSON.stringify(b.value);

export const subscriptions = Subscription.make<Model, Message, RerecordMicService>()((entry) => ({
  rerecordAvatar: entry(
    { id: Schema.String },
    {
      modelToDependencies: (model) => ({ id: model.id }),
      dependenciesToStream: ({ id }) =>
        listening<Message>((emit) => {
          let last: Option.Option<Avatar> | null = null;
          const check = () => {
            const next = avatarOf(id);
            if (last && sameAvatar(last, next)) return;
            last = next;
            emit(Message.ChangedAvatar({ avatar: next }));
          };
          const stops = [useVoices.subscribe(check), useAvatars.subscribe(check)];
          check();
          return () => { for (const stop of stops) stop(); };
        }),
    },
  ),
  rerecordRecording: entry(
    { take: Schema.Option(Schema.Number) },
    {
      modelToDependencies: (model) => ({ take: model.mic._tag === "Recording" ? Option.some(model.mic.take) : Option.none<number>() }),
      dependenciesToStream: ({ take: recording }) =>
        Option.match(recording, {
          onNone: () => Stream.empty,
          onSome: (take) =>
            Stream.mergeAll([
              Stream.tick("1 second").pipe(Stream.drop(1), Stream.map(() => Message.TickedRecording({ take }))),
              emitting<Message, RerecordMicService>((emit) =>
                Effect.gen(function* () {
                  const mic = yield* RerecordMic.get;
                  yield* Effect.acquireRelease(Effect.sync(() => mic.onError(() => emit(Message.FailedRecording({ take })))), (stop) => Effect.sync(stop));
                  return yield* Effect.never;
                }).pipe(Effect.catch(() => Effect.void))),
            ], { concurrency: "unbounded" }),
        }),
    },
  ),
}));

export const managedResources = ManagedResource.make<Model, Message>()((entry) => ({
  rerecordMic: entry(Schema.Option(Schema.Struct({ take: Schema.Number })), {
    resource: RerecordMic,
    modelToMaybeRequirements: (model) => (model.mic._tag === "Idle" ? Option.none() : Option.some({ take: model.mic.take })),
    acquire: ({ take }) => acquireMic({ take, meter: false, capture: false }),
    release: releaseMic,
    onAcquired: (mic) => Message.AcquiredMic({ take: mic.take }),
    onAcquireError: (error) => Message.FailedAcquireMic({ error: typeof error === "string" ? error : "Microphone unavailable." }),
    onReleased: () => Message.ReleasedMic(),
  }),
}));
