/**
 * MODEL and MESSAGES. Data definitions only: no runtime, no DOM.
 *
 * Everything the screens show is here: the reader's progress, the passage on the table, what is
 * playing, the take being recorded or checked, and the word being practised. The view reads it
 * and `update` changes it; the microphone, the voice and the judge are Commands, Subscriptions
 * and one managed resource that answer with the Messages below.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { defineTaggedUnion } from "foldkit/schema";
import { Attempt, Band, Deck, Judgement, Listen, Lookup, LiveState, Mic, MicUse, Passage, Practising, PracticeWord, Progress, Recording, Score, Segment, Sound, WordInfo } from "@readaloud/practice/schemas";

export { Attempt, Band, Deck, Lookup, Mic, MicUse, Passage, Practising, PracticeWord, Progress, Recording, Sound, WordInfo };

// Cadence's own state ------------------------------------------------------------------------

/** A scored reading, kept only while its results are open. */
export const Result = Schema.Struct({
  passage: Passage,
  judgement: Judgement,
  score: Score,
  /** Seconds of speech. */
  speech: Schema.Number,
  phrase: Schema.String,
  recording: Recording,
});
export type Result = typeof Result.Type;

export const Tab = Schema.Literals(["read", "words", "history"]);
export type Tab = typeof Tab.Type;

/** What fills the screen: the tabs, or one of the flows that take it over. */
export const Screen = defineTaggedUnion({
  Tabs: {},
  Reading: {},
  Results: { result: Result },
  /** One word at a time. `back` is the results the drill began from; without it, the tabs. */
  Drill: { words: Schema.Array(PracticeWord), index: Schema.Number, back: Schema.Option(Result) },
});
export type Screen = typeof Screen.Type;

/** The sheet over the screen, one at a time. */
export const Sheet = defineTaggedUnion({
  Closed: {},
  /**
   * `newId` is the next reader's id. It is asked for when the sheet opens, so adding a reader
   * twice in a row can't make two.
   */
  Readers: { adding: Schema.String, renaming: Schema.Option(Schema.String), confirming: Schema.Option(Schema.String), newId: Schema.Option(Schema.String) },
  Level: {},
  /** The word in `practising`. `from` names what opened it: a word's index in the results, or its key in the bank. */
  Word: { from: Schema.String },
});
export type Sheet = typeof Sheet.Type;

/** A reading, from "ready" through recording (the microphone's state) to the judge. */
export const Reading = Schema.Struct({
  /** The take the judge is checking, and its length in seconds. */
  judging: Schema.Option(Schema.Struct({ take: Schema.Number, seconds: Schema.Number })),
  error: Schema.String,
  notice: Schema.String,
  /** The live coach's marks for the take being recorded. */
  live: LiveState,
  /** The last input levels, 0 to 1, oldest first. */
  levels: Schema.Array(Schema.Number),
});

export const Model = Schema.Struct({
  progress: Progress,
  /** The local calendar day, YYYY-MM-DD: streaks and "Today" are told from it. */
  today: Schema.String,
  /** A touch screen says "Tap"; a mouse or trackpad says "Click". */
  coarsePointer: Schema.Boolean,
  tab: Tab,
  screen: Screen,
  sheet: Sheet,
  wordsTab: Schema.Literals(["todo", "mastered"]),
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

/** What the app is told when it starts. */
export const Flags = Schema.Struct({
  /** What was stored under the progress key, parsed, or null. */
  stored: Schema.Unknown,
  today: Schema.String,
  coarsePointer: Schema.Boolean,
});
export type Flags = typeof Flags.Type;

/** Messages are facts in the past tense, grouped below by their source. */
export const Message = defineMessageUnion({
  // From the reader: getting around
  ClickedTab: { tab: Tab },
  ClickedStartReading: {},
  ClickedCloseReading: {},
  ClickedCloseResults: {},
  ClickedNextPassage: {},
  ClickedReadAgain: { passage: Passage },
  ClickedCloseSheet: {},
  // From the reader: the passage
  ClickedAnotherPassage: {},
  PickedBand: { band: Band },
  ClickedLevel: {},
  ClickedListen: { kind: Schema.Literals(["mine", "voice"]) },
  // From the reader: a take
  ClickedRecord: {},
  ClickedStopRecording: {},
  ClickedCancelJudging: {},
  // From the reader: words
  ClickedMarkedWord: { index: Schema.Number },
  ClickedPractiseMissed: {},
  PickedWordsTab: { tab: Schema.Literals(["todo", "mastered"]) },
  ClickedBankWord: { key: Schema.String },
  ClickedPractiseBank: {},
  ClickedHearWord: {},
  ClickedTryWord: {},
  ClickedDrillNext: {},
  ClickedDrillPrevious: {},
  ClickedStopDrill: {},
  // From the reader: readers
  ClickedReaders: {},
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
  SucceededJudgeReading: { take: Schema.Number, result: Result, at: Schema.Number },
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
  CompletedScroll: {},
  CompletedFocus: {},
  CompletedHoldSheet: {},

  // From the microphone (a managed resource)
  AcquiredMic: { take: Schema.Number },
  FailedAcquireMic: { error: Schema.String },
  ReleasedMic: {},

  // From Subscriptions
  ChangedDay: { today: Schema.String },
  /** Escape, or a press on the dimmed page around a sheet. */
  DismissedSheet: {},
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
