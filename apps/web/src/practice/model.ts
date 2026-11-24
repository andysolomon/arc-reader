/**
 * MODEL and MESSAGES for ReadAloud's Practice screen. Data definitions only: no runtime, no DOM.
 *
 * The screen is a child program of the Foldkit shell (src/shell), which opens it on /practice
 * and lets it go on leaving. The engine's data and the state Cadence keeps the same way come
 * from packages/practice/src/schemas.ts.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";
import { Attempt, Band, Deck, Judgement, Listen, Lookup, LiveState, Mic, MicUse, Passage, Practising, PracticeWord, Progress, Recording, Score, Segment, Sound, WordInfo } from "@readaloud/practice/schemas";

export { Attempt, Band, Deck, Lookup, Mic, MicUse, Passage, Practising, PracticeWord, Progress, Recording, Sound, WordInfo };

/** A scored reading, kept only while its results are open. */
export const Result = Schema.Struct({
  passage: Passage,
  judgement: Judgement,
  score: Score,
  /** Seconds of speech. */
  speech: Schema.Number,
  phrase: Schema.String,
  /** The reader's streak after this round, for "day 3 of your streak". */
  streakDay: Schema.Number,
  recording: Recording,
});
export type Result = typeof Result.Type;

/** What fills the screen. */
export const Screen = defineTaggedUnion({
  Start: {},
  Reading: {},
  /** The take the judge is checking, and its length in seconds. */
  Judging: { take: Schema.Number, seconds: Schema.Number },
  Results: { result: Result },
  /** One word at a time. `back` is the results the drill began from; without it, the start. */
  Drill: { words: Schema.Array(PracticeWord), index: Schema.Number, back: Schema.Option(Result) },
});
export type Screen = typeof Screen.Type;

/** What is open over the screen, one at a time. */
export const Overlay = defineTaggedUnion({
  Closed: {},
  LevelMenu: {},
  /** The word in `practising`, under its anchor: a marked word's index in the results, or a banked word's key. */
  Word: { anchor: Schema.String },
  /** `newId` is the next reader's id, asked for when the dialog opens, so adding twice can't make two. */
  Readers: { adding: Schema.String, renaming: Schema.Option(Schema.String), confirming: Schema.Option(Schema.String), newId: Schema.Option(Schema.String) },
});
export type Overlay = typeof Overlay.Type;

export const Reading = Schema.Struct({
  error: Schema.String,
  notice: Schema.String,
  /** The live coach's marks for the take being recorded. */
  live: LiveState,
  /** The last input levels, 0 to 1, oldest first. */
  levels: Schema.Array(Schema.Number),
});

export const Model = Schema.Struct({
  progress: Progress,
  /** The local calendar day, YYYY-MM-DD: streaks are told from it. */
  today: Schema.String,
  screen: Screen,
  overlay: Overlay,
  /** The word bank shows three words until it is opened up. */
  bankOpen: Schema.Boolean,
  deck: Deck,
  listen: Listen,
  mic: Mic,
  micError: Schema.String,
  /** Counts the takes recorded. */
  takes: Schema.Number,
  reading: Reading,
  practising: Schema.Option(Practising),
  /** Counts the words shown for practice. */
  practised: Schema.Number,
});
export type Model = typeof Model.Type;

/** What the screen is told when it opens. */
export const Flags = Schema.Struct({
  /** What was stored under the progress key, parsed, or null. */
  stored: Schema.Unknown,
  today: Schema.String,
});
export type Flags = typeof Flags.Type;

/** Messages are facts in the past tense, grouped below by their source. */
export const Message = defineMessageUnion({
  // From the reader: getting around
  ClickedStartReading: {},
  ClickedBack: {},
  ClickedReadAgain: {},
  ClickedNextPassage: {},
  ClickedSettings: {},
  // From the reader: the level and the passage
  PickedBand: { band: Band },
  ClickedLevelMenu: {},
  PickedLevelFromMenu: { band: Band },
  ClickedAnotherPassage: {},
  ClickedHearPassage: {},
  ClickedListen: { kind: Schema.Literals(["mine", "voice"]) },
  // From the reader: a take
  ClickedRecord: {},
  ClickedStopRecording: {},
  ClickedCancelJudging: {},
  // From the reader: words
  ClickedMarkedWord: { index: Schema.Number },
  ClickedBankWord: { key: Schema.String },
  ClickedShowAllWords: {},
  ClickedPractiseMissed: {},
  ClickedPractiseBank: {},
  ClickedHearWord: {},
  ClickedTryWord: {},
  ClickedDrillNext: {},
  ClickedDrillPrevious: {},
  ClickedStopDrill: {},
  // From the reader: readers
  ClickedChangeReader: {},
  PickedReader: { id: Schema.String },
  ClickedRename: {},
  ChangedRename: { name: Schema.String },
  SubmittedRename: {},
  ClickedRemoveReader: { id: Schema.String },
  ChangedNewReader: { name: Schema.String },
  SubmittedNewReader: {},

  // From Commands
  MintedReaderId: { id: Schema.String },
  LoadedPassage: { load: Schema.Number, passage: Passage },
  FailedLoadPassage: { load: Schema.Number },
  RecordedTake: { take: Schema.Number, recording: Recording },
  /** The recording closed with nothing in it, or couldn't be closed. */
  FailedFinishRecording: { take: Schema.Number },
  SucceededJudgeReading: { take: Schema.Number, passage: Passage, judgement: Judgement, score: Score, speech: Schema.Number, phrase: Schema.String, recording: Recording, at: Schema.Number },
  /** The take was silent or mostly not this passage, so it isn't scored. */
  RejectedOffScript: { take: Schema.Number },
  FailedJudgeReading: { take: Schema.Number, error: Schema.String },
  CompletedCancelJudgeReading: {},
  SucceededJudgeWord: { id: Schema.Number, result: Schema.Literals(["correct", "wrong", "unsure"]), heard: Schema.String, at: Schema.Number },
  FailedJudgeWord: { id: Schema.Number, error: Schema.String },
  SucceededLookUpWord: { id: Schema.Number, info: WordInfo },
  FailedLookUpWord: { id: Schema.Number, error: Schema.String },
  CompletedSpeakWord: { id: Schema.Number },
  FailedSpeakWord: { id: Schema.Number, error: Schema.String },
  CompletedSaveProgress: {},
  FailedSaveProgress: {},
  CompletedStopPlayback: {},
  CompletedFocus: {},
  CompletedNavigate: {},
  CompletedPlace: {},
  CompletedHoldDialog: {},

  // From the microphone (a managed resource)
  AcquiredMic: { take: Schema.Number },
  FailedAcquireMic: { error: Schema.String },
  ReleasedMic: {},

  // From Subscriptions
  /** Escape, a press outside the open popover or on the dialog's backdrop. */
  DismissedOverlay: {},
  ChangedDay: { today: Schema.String },
  TickedRecording: { take: Schema.Number },
  MeasuredMicLevel: { take: Schema.Number, level: Schema.Number },
  FailedRecording: { take: Schema.Number },
  /** The live coach's transcript of the take so far, from where the last one settled. */
  HeardLive: { take: Schema.Number, segments: Schema.mutable(Schema.Array(Segment)) },
  StartedPlayback: { play: Schema.Number },
  EndedPlayback: { play: Schema.Number },
  FailedPlayback: { play: Schema.Number, error: Schema.String },
});
export type Message = typeof Message.Type;
