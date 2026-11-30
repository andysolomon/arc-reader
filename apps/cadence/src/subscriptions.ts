/**
 * SUBSCRIPTIONS and the MANAGED MICROPHONE: work that lasts as long as the Model says it does.
 *
 * Each entry names the part of the Model it depends on. When that part changes the runtime
 * stops the entry's stream and starts it again, and stopping it stops what it was doing: the
 * voice goes quiet, the coach's request is aborted, the timers end.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { ManagedResource, Subscription } from "foldkit";
import { dayOf } from "@readaloud/practice/score";
import { Mic, acquireMic, releaseMic, type MicService } from "@readaloud/practice/mic";
import { coach, dismissals, emitting, playback } from "@readaloud/practice/streams";
import { Message, Sound, type Model } from "./model";
import { readyPassage } from "./update";

/** The wave gets a new bar this often. */
const LEVEL_EVERY = "70 millis";

/** The take being recorded, when the microphone is recording for a reading. */
const readingTake = (model: Model): Option.Option<number> =>
  model.mic._tag === "Recording" && model.mic.use === "reading" ? Option.some(model.mic.take) : Option.none();

/** While a sheet is open: Escape closes it, and so does a press on the dimmed page around it. */
const sheetDismissals = dismissals(() => Message.DismissedSheet(), (target) => target.classList.contains("scrim"));

export const subscriptions = Subscription.make<Model, Message, MicService>()((entry) => ({
  sheet: entry(
    { open: Schema.Boolean },
    {
      modelToDependencies: (model) => ({ open: model.sheet._tag !== "Closed" }),
      dependenciesToStream: ({ open }) => (open ? sheetDismissals : Stream.empty),
    },
  ),

  // Streaks and "Today" follow the calendar, even with the app left open overnight.
  day: Subscription.persistentEntry(
    Stream.tick("1 minute").pipe(Stream.map(() => dayOf(Date.now())), Stream.changes, Stream.drop(1), Stream.map((today) => Message.ChangedDay({ today }))),
  ),

  // While a take is recorded: its seconds, and a failing recorder. A reading also draws its wave.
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

  // The live coach runs for one take of one passage. Where the last transcript settled changes
  // with every answer, so it is read as the coach goes instead of restarting it.
  coach: entry(
    { take: Schema.Option(Schema.Number), text: Schema.String, audioFrom: Schema.Number },
    {
      modelToDependencies: (model) => ({
        take: readingTake(model),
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

/**
 * The microphone is open exactly while the Model's `mic` is not Idle. A new take asks for it
 * again; leaving a screen mid-take lets it go without anyone having to remember to.
 */
export const managedResources = ManagedResource.make<Model, Message>()((entry) => ({
  mic: entry(Schema.Option(Schema.Struct({ take: Schema.Number, meter: Schema.Boolean })), {
    resource: Mic,
    modelToMaybeRequirements: (model) => (model.mic._tag === "Idle" ? Option.none() : Option.some({ take: model.mic.take, meter: model.mic.use === "reading" })),
    // A reading draws its wave and feeds the live coach; a single word needs neither.
    acquire: ({ take, meter }) => acquireMic({ take, meter, capture: meter }),
    release: releaseMic,
    onAcquired: (mic) => Message.AcquiredMic({ take: mic.take }),
    onAcquireError: (error) => Message.FailedAcquireMic({ error: typeof error === "string" ? error : "Microphone unavailable." }),
    onReleased: () => Message.ReleasedMic(),
  }),
}));
