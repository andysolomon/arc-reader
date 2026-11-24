/**
 * SUBSCRIPTIONS and the MANAGED MICROPHONE: work that lasts as long as the Model says it does.
 * Changing the part of the Model an entry depends on stops it: the voice goes quiet, the
 * coach's request is aborted, the timers end, the microphone is let go.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { ManagedResource, Subscription } from "foldkit";
import { Mic, acquireMic, releaseMic, type MicService } from "@readaloud/practice/mic";
import { dayOf } from "@readaloud/practice/score";
import { coach, dismissals, emitting, playback } from "@readaloud/practice/streams";
import { Message, Sound, type Model } from "./model";
import { readyPassage } from "./update";

/** The meter gets a new bar this often. */
const LEVEL_EVERY = "70 millis";

/**
 * What closes the open popover or dialog: a press on the dialog's backdrop, on the passage's
 * plain words, or anywhere outside the popover's anchor (the block the popover hangs from).
 */
export function outsideOverlay(target: Element): boolean {
  if (target.matches("[data-backdrop]")) return true;
  if (target.closest("[data-dismiss-plain]") && !target.closest("button")) return true;
  const popover = document.querySelector("[data-popover]");
  const anchor = popover?.parentElement;
  return !!anchor && !anchor.contains(target);
}

const overlayDismissals = dismissals(() => Message.DismissedOverlay(), outsideOverlay);

export const subscriptions = Subscription.make<Model, Message, MicService>()((entry) => ({
  overlay: entry(
    { open: Schema.Boolean },
    {
      modelToDependencies: (model) => ({ open: model.overlay._tag !== "Closed" }),
      dependenciesToStream: ({ open }) => (open ? overlayDismissals : Stream.empty),
    },
  ),

  // Streaks follow the calendar, even with the screen left open overnight.
  day: Subscription.persistentEntry(
    Stream.tick("1 minute").pipe(Stream.map(() => dayOf(Date.now())), Stream.changes, Stream.drop(1), Stream.map((today) => Message.ChangedDay({ today }))),
  ),

  // While a take is recorded: its seconds, and a failing recorder. A reading also draws its meter.
  recording: entry(
    { take: Schema.Option(Schema.Number), meter: Schema.Boolean },
    {
      modelToDependencies: (model) => ({
        take: model.mic._tag === "Recording" ? Option.some(model.mic.take) : Option.none<number>(),
        meter: model.mic._tag === "Recording" && model.mic.use === "reading",
      }),
      dependenciesToStream: ({ take: recording, meter }) =>
        Option.match(recording, {
          onNone: () => Stream.empty,
          onSome: (take) =>
            Stream.mergeAll([
              Stream.tick("1 second").pipe(Stream.drop(1), Stream.map(() => Message.TickedRecording({ take }))),
              emitting<Message, MicService>((emit) =>
                Effect.gen(function* () {
                  const mic = yield* Mic.get;
                  yield* Effect.acquireRelease(Effect.sync(() => mic.onError(() => emit(Message.FailedRecording({ take })))), (stop) => Effect.sync(stop));
                  if (!meter) return yield* Effect.never;
                  while (true) {
                    yield* Effect.sleep(LEVEL_EVERY);
                    emit(Message.MeasuredMicLevel({ take, level: mic.level() }));
                  }
                }).pipe(Effect.catch(() => Effect.void))),
            ], { concurrency: "unbounded" }),
        }),
    },
  ),

  // The live coach runs for one take of one passage, reading where the last transcript settled as it goes.
  coach: entry(
    { take: Schema.Option(Schema.Number), text: Schema.String, audioFrom: Schema.Number },
    {
      modelToDependencies: (model) => ({
        take: model.screen._tag === "Reading" && model.mic._tag === "Recording" && model.mic.use === "reading" ? Option.some(model.mic.take) : Option.none<number>(),
        text: Option.match(readyPassage(model.deck), { onNone: () => "", onSome: (passage) => passage.text }),
        audioFrom: model.reading.live.audioFrom,
      }),
      keepAliveEquivalence: (a, b) => Option.getOrElse(a.take, () => -1) === Option.getOrElse(b.take, () => -1) && a.text === b.text,
      dependenciesToStream: ({ take, text }, read: () => { readonly audioFrom: number }) =>
        Option.isSome(take) && text ? coach(() => read().audioFrom, (segments) => Message.HeardLive({ take: take.value, segments })) : Stream.empty,
    },
  ),

  // One thing plays at a time. The stream is the sound: it ends when `playing` empties or names another.
  playback: entry(
    { play: Schema.Option(Schema.Number), sound: Schema.Option(Sound) },
    {
      modelToDependencies: (model) => ({
        play: Option.map(model.listen.playing, (playing) => playing.play),
        sound: Option.map(model.listen.playing, (playing) => playing.sound),
      }),
      keepAliveEquivalence: (a, b) => Option.getOrElse(a.play, () => -1) === Option.getOrElse(b.play, () => -1),
      dependenciesToStream: ({ play, sound }: { readonly play: Option.Option<number>; readonly sound: Option.Option<Sound> }) =>
        Option.isSome(play) && Option.isSome(sound)
          ? playback<Message>(sound.value, {
            started: () => Message.StartedPlayback({ play: play.value }),
            ended: () => Message.EndedPlayback({ play: play.value }),
            failed: (error) => Message.FailedPlayback({ play: play.value, error }),
          })
          : Stream.empty,
    },
  ),
}));

/** The microphone is open exactly while the Model's `mic` is not Idle. */
export const managedResources = ManagedResource.make<Model, Message>()((entry) => ({
  mic: entry(Schema.Option(Schema.Struct({ take: Schema.Number, meter: Schema.Boolean })), {
    resource: Mic,
    modelToMaybeRequirements: (model) => (model.mic._tag === "Idle" ? Option.none() : Option.some({ take: model.mic.take, meter: model.mic.use === "reading" })),
    // A reading draws its meter and feeds the live coach; a single word needs neither.
    acquire: ({ take, meter }) => acquireMic({ take, meter, capture: meter }),
    release: releaseMic,
    onAcquired: (mic) => Message.AcquiredMic({ take: mic.take }),
    onAcquireError: (error) => Message.FailedAcquireMic({ error: typeof error === "string" ? error : "Microphone unavailable." }),
    onReleased: () => Message.ReleasedMic(),
  }),
}));
