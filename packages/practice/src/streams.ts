/**
 * Streams a Foldkit app turns into Subscriptions: the voice or a take playing, the live coach
 * following a reading, and the keys and presses that close an overlay. Each takes the app's own
 * Message constructors, and stopping the stream stops what it was doing.
 */
import { Effect, Option, Queue, Stream, type Scope } from "effect";
import { JUDGE_SAMPLE_RATE, resample } from "./audio";
import { transcribeAudio, type Transcript } from "./judge";
import { Mic, type MicService } from "./mic";
import { encodeWav } from "./pcm";
import { Sound } from "./schemas";
import { playClip, speakPassage } from "./speak";

/** A stream whose body offers values for as long as it runs. */
export const emitting = <A, R>(body: (emit: (value: A) => void) => Effect.Effect<unknown, never, R | Scope.Scope>) =>
  Stream.callback<A, never, R>((queue) => body((value) => { Queue.offerUnsafe(queue, value); }));

/** The coach looks for new audio this often. */
const COACH_EVERY = "400 millis";
/** A transcript needs this much audio to be worth asking for. */
const COACH_MIN_SECONDS = 2;
/** Rest between one transcript coming back and the next being asked for. */
const COACH_REST = "1200 millis";
/** After this many failures in a row the coach stays quiet for the rest of the take. */
const COACH_MAX_FAILURES = 3;

/**
 * Follows a reading as it is recorded: every couple of seconds the audio not yet settled goes
 * to the speech server, and each transcript becomes a Message. It is a convenience on top of
 * the final check, so any failure just leaves the passage unmarked.
 */
export const coach = <A>(audioFrom: () => number, heard: (segments: Transcript["segments"]) => A) =>
  emitting<A, MicService>((emit) =>
    Effect.gen(function* () {
      const mic = yield* Mic.get;
      let failures = 0;
      while (failures < COACH_MAX_FAILURES) {
        yield* Effect.sleep(COACH_EVERY);
        const audio = mic.samplesSince(audioFrom());
        if (!audio || audio.samples.length / audio.sampleRate < COACH_MIN_SECONDS) continue;
        const wav = encodeWav(resample(audio.samples, audio.sampleRate, JUDGE_SAMPLE_RATE), JUDGE_SAMPLE_RATE);
        // A busy server isn't waited for: the next round asks again.
        const transcript = yield* Effect.option(Effect.tryPromise((signal) => transcribeAudio(wav, "fast", signal, 0)));
        if (Option.isSome(transcript)) { failures = 0; emit(heard(transcript.value.segments)); } else failures++;
        yield* Effect.sleep(COACH_REST);
      }
    }).pipe(Effect.catch(() => Effect.void)));

/** Play a sound to its end, saying when it begins and how it ended. */
export const playback = <A>(sound: Sound, on: { started: () => A; ended: () => A; failed: (error: string) => A }) =>
  emitting<A, never>((emit) =>
    Effect.tryPromise({
      try: (signal): Promise<unknown> =>
        Sound.match<Promise<unknown>>(sound, {
          Mine: ({ clip }) => playClip(clip, signal),
          Voice: ({ text }) => speakPassage(text, signal, () => { if (!signal.aborted) emit(on.started()); }),
        }),
      catch: (error) => (error instanceof Error && error.message ? error.message : "Couldn't play that."),
    }).pipe(Effect.match({ onSuccess: () => emit(on.ended()), onFailure: (error) => emit(on.failed(error)) })));

/**
 * While an overlay is open: Escape, a press outside it, or a press on a backdrop closes it.
 * `outside(target)` decides what counts as outside for the overlay that is open.
 */
export const dismissals = <A>(dismissed: () => A, outside: (target: Element) => boolean) =>
  emitting<A, never>((emit) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); emit(dismissed()); } };
          const onPress = (e: Event) => { if (e.target instanceof Element && outside(e.target)) emit(dismissed()); };
          document.addEventListener("keydown", onKey, true);
          document.addEventListener("pointerdown", onPress, true);
          return () => { document.removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", onPress, true); };
        }),
        (stop) => Effect.sync(stop),
      );
      return yield* Effect.never;
    }));
