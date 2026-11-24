/**
 * COMMANDS: every side effect the screens can ask for, as named values.
 *
 * The practice engine (packages/practice) does the work: it fetches passages, checks a take and
 * looks words up, and ReadAloud still calls it from React, so it stays as promises. Each Command
 * runs one of its calls as an Effect: stopping the Effect stops the request, and every failure
 * becomes a Message, so no Command can fail.
 */
import { Effect, Schema } from "effect";
import { Command } from "foldkit";
import { prepareTake } from "@readaloud/practice/audio";
import { judgeReading, judgeWord } from "@readaloud/practice/judge";
import { nextPassage } from "@readaloud/practice/passages";
import { toStored } from "@readaloud/practice/progress";
import { feedback, scoreReading } from "@readaloud/practice/score";
import { speakWord, stopPlayback } from "@readaloud/practice/speak";
import { lookUpWord } from "@readaloud/practice/wordInfo";
import { Mic } from "@readaloud/practice/mic";
import { Band, Message, Passage, Progress, Recording } from "./model";

/** Where progress is kept on this device. ReadAloud's Practice keeps its own under another name. */
export const PROGRESS_KEY = "cadence:practice";

const said = (error: unknown, otherwise: string) => (error instanceof Error && error.message ? error.message : otherwise);

/** One engine call as an Effect: its signal aborts when the Effect is stopped, and it fails with a sentence to show. */
const engine = <A>(call: (signal: AbortSignal) => Promise<A>, otherwise: string) =>
  Effect.tryPromise({ try: call, catch: (error) => said(error, otherwise) });

/** A new reader's id. Randomness is a side effect, so `update` asks for it. */
export const MintReaderId = Command.define("MintReaderId", {
  messages: [Message.MintedReaderId],
  execute: Effect.sync(() => Message.MintedReaderId({ id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `reader-${Date.now().toString(36)}` })),
});

/** A passage at `band` that isn't one of `avoid`: a current NPR passage when one fits, else a bundled one. */
export const LoadPassage = Command.define("LoadPassage", {
  args: { band: Band, avoid: Schema.Array(Schema.String), load: Schema.Number },
  messages: [Message.LoadedPassage, Message.FailedLoadPassage],
  execute: ({ band, avoid, load }) =>
    engine((signal) => nextPassage(band, { avoid: [...avoid], signal }), "Couldn't load a passage.").pipe(
      Effect.map((passage) => Message.LoadedPassage({ load, passage })),
      Effect.catch(() => Effect.succeed(Message.FailedLoadPassage({ load }))),
    ),
});

/** Close the take being recorded into a file. */
export const FinishRecording = Command.define("FinishRecording", {
  args: { take: Schema.Number },
  messages: [Message.RecordedTake, Message.FailedFinishRecording],
  execute: ({ take }) =>
    Mic.get.pipe(
      Effect.flatMap((mic) => Effect.promise(() => mic.finish())),
      Effect.map((recording) => (recording ? Message.RecordedTake({ take, recording }) : Message.FailedFinishRecording({ take }))),
      Effect.catch(() => Effect.succeed(Message.FailedFinishRecording({ take }))),
    ),
});

/**
 * Judge one take: its words from a transcript, and how it was read from the judge that hears
 * it. Cancel interrupts it, which also stops its requests.
 */
export const JudgeReading = Command.define("JudgeReading", {
  args: { take: Schema.Number, passage: Passage, recording: Recording },
  messages: [Message.SucceededJudgeReading, Message.RejectedOffScript, Message.FailedJudgeReading],
  interrupt: true,
  execute: ({ take, passage, recording }) =>
    engine(async (signal) => {
      const prepared = await prepareTake(recording);
      const judgement = await judgeReading(passage.text, prepared, signal);
      if (judgement.offScript) return Message.RejectedOffScript({ take });
      const score = scoreReading(judgement, prepared.speech);
      return Message.SucceededJudgeReading({
        take,
        at: Date.now(),
        result: { passage, judgement, score, speech: prepared.speech, phrase: feedback(score, judgement.prosody?.pace ?? 3), recording },
      });
    }, "Checking the reading failed. Please retry.").pipe(
      Effect.catch((error) => Effect.succeed(Message.FailedJudgeReading({ take, error }))),
    ),
});

/** "Try this word": the word on its own, checked against a transcript of the clip. */
export const JudgeWord = Command.define("JudgeWord", {
  args: { id: Schema.Number, word: Schema.String, recording: Recording },
  messages: [Message.SucceededJudgeWord, Message.FailedJudgeWord],
  execute: ({ id, word, recording }) =>
    engine(async (signal) => {
      const { result, heard } = await judgeWord(word, await prepareTake(recording), signal);
      return Message.SucceededJudgeWord({ id, result, heard, at: Date.now() });
    }, "Checking failed. Please try again.").pipe(
      Effect.catch((error) => Effect.succeed(Message.FailedJudgeWord({ id, error }))),
    ),
});

/** How to say a word, what it means in its sentence, and where it comes from. Answers are kept on this device. */
export const LookUpWord = Command.define("LookUpWord", {
  args: { id: Schema.Number, word: Schema.String, sentence: Schema.optional(Schema.String) },
  messages: [Message.SucceededLookUpWord, Message.FailedLookUpWord],
  execute: ({ id, word, sentence }) =>
    engine(() => lookUpWord(word, sentence), "Couldn't look this word up right now.").pipe(
      Effect.map((info) => Message.SucceededLookUpWord({ id, info })),
      Effect.catch((error) => Effect.succeed(Message.FailedLookUpWord({ id, error }))),
    ),
});

/** Say one word in the app's voice. */
export const SpeakWord = Command.define("SpeakWord", {
  args: { id: Schema.Number, word: Schema.String },
  messages: [Message.CompletedSpeakWord, Message.FailedSpeakWord],
  execute: ({ id, word }) =>
    engine((signal) => speakWord(word, signal), "Couldn't play the word.").pipe(
      Effect.as(Message.CompletedSpeakWord({ id })),
      Effect.catch((error) => Effect.succeed(Message.FailedSpeakWord({ id, error }))),
    ),
});

/** Stop whatever is playing: a word, the passage, or the reader's own take. */
export const StopPlayback = Command.define("StopPlayback", {
  messages: [Message.CompletedStopPlayback],
  execute: Effect.sync(() => { stopPlayback(); return Message.CompletedStopPlayback(); }),
});

/**
 * Keep the readers' progress on this device, in the form the React app wrote, so progress made
 * before the rebuild is still there. The whole state is written each time, so a repeat changes
 * nothing.
 */
export const SaveProgress = Command.define("SaveProgress", {
  args: { progress: Progress },
  messages: [Message.CompletedSaveProgress, Message.FailedSaveProgress],
  execute: ({ progress }) =>
    Effect.try({ try: () => localStorage.setItem(PROGRESS_KEY, JSON.stringify(toStored(progress))), catch: () => "full" }).pipe(
      Effect.as(Message.CompletedSaveProgress()),
      Effect.catch(() => Effect.succeed(Message.FailedSaveProgress())),
    ),
});

/** After the next paint, when what `update` just changed is on the page. */
const afterPaint = <A>(work: () => A) =>
  Effect.callback<A>((resume) => {
    const frame = requestAnimationFrame(() => resume(Effect.sync(work)));
    return Effect.sync(() => cancelAnimationFrame(frame));
  });

/** Each screen starts at its top. */
export const ScrollToTop = Command.define("ScrollToTop", {
  messages: [Message.CompletedScroll],
  execute: Effect.sync(() => { window.scrollTo(0, 0); return Message.CompletedScroll(); }),
});

/** Keep the reader's place on screen as the passage scrolls under the recorder. */
export const ScrollToPlace = Command.define("ScrollToPlace", {
  messages: [Message.CompletedScroll],
  execute: afterPaint(() => {
    document.querySelector(".passage .hl-here")?.scrollIntoView({ block: "center", behavior: "smooth" });
    return Message.CompletedScroll();
  }),
});

/** Put the cursor in a field that has just appeared. */
export const FocusField = Command.define("FocusField", {
  args: { id: Schema.String },
  messages: [Message.CompletedFocus],
  execute: ({ id }) => afterPaint(() => { document.getElementById(id)?.focus(); return Message.CompletedFocus(); }),
});
