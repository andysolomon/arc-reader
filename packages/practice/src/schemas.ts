/**
 * The practice engine's data as Effect Schemas, and the state both Foldkit apps keep the same
 * way: the passage deck, what is playing, the microphone, and the word being practised.
 * Data definitions only: no runtime, no DOM.
 */
import { Schema } from "effect";
import { defineTaggedUnion } from "foldkit/schema";

export const Band = Schema.Literals(["6-8", "9-12", "college", "advanced"]);

export const BankWord = Schema.Struct({ word: Schema.String, missed: Schema.Number, clean: Schema.Number, lastAt: Schema.Number });

export const Round = Schema.Struct({
  at: Schema.Number, passageId: Schema.String, band: Band, accuracy: Schema.Number, wcpm: Schema.Number, phrasing: Schema.Number, points: Schema.Number,
  title: Schema.optional(Schema.String), author: Schema.optional(Schema.String),
});

const practiceData = {
  band: Band,
  points: Schema.Number,
  streak: Schema.Struct({ days: Schema.Number, lastDay: Schema.NullOr(Schema.String) }),
  history: Schema.Array(Round),
  words: Schema.Record(Schema.String, BankWord),
};

/** The current reader's progress at the top, and the other readers on this device under `others`. */
export const Progress = Schema.Struct({
  ...practiceData,
  readerId: Schema.String,
  readerName: Schema.String,
  others: Schema.Record(Schema.String, Schema.Struct({ ...practiceData, name: Schema.String })),
});
export type Progress = typeof Progress.Type;

export const Passage = Schema.Struct({
  id: Schema.String, band: Band, text: Schema.String, title: Schema.String, url: Schema.String,
  source: Schema.Literals(["npr", "public-domain"]), author: Schema.optional(Schema.String),
});
export type Passage = typeof Passage.Type;

const token = { index: Schema.Number, pre: Schema.String, word: Schema.String, post: Schema.String, space: Schema.Boolean };

export const WordResult = Schema.Struct({
  ...token,
  verdict: Schema.Literals(["correct", "mispronounced", "substituted", "skipped", "unsure"]),
  heard: Schema.optional(Schema.String),
});

export const Judgement = Schema.Struct({
  words: Schema.mutable(Schema.Array(WordResult)),
  prosody: Schema.NullOr(Schema.Struct({ phrasing: Schema.Number, expression: Schema.Number, pace: Schema.Number })),
  prosodyIssue: Schema.optional(Schema.String),
  offScript: Schema.Boolean,
});

export const Score = Schema.Struct({
  correct: Schema.Number, counted: Schema.Number, unsure: Schema.Number, accuracy: Schema.Number, wcpm: Schema.Number,
  missed: Schema.mutable(Schema.Array(WordResult)), points: Schema.Number,
});

export const LiveState = Schema.Struct({ words: Schema.mutable(Schema.Array(WordResult)), audioFrom: Schema.Number, cursor: Schema.Number });

export const Segment = Schema.Struct({ start: Schema.Number, end: Schema.Number, text: Schema.String });

const text = Schema.NullOr(Schema.String);
export const WordInfo = Schema.Struct({ respelling: text, ipa: text, partOfSpeech: text, meaning: text, root: text, rootMeaning: text, etymology: text });

/** A recording as the browser made it. It stays an object: the judge and the player read its bytes. */
export const Recording = Schema.instanceOf(Blob);

/** A word to practise: what it's called out for, the help under it, and the sentence it was read in. */
export const PracticeWord = Schema.Struct({
  word: Schema.String,
  label: Schema.String,
  /** The label's colour: a mark's own, or plain for a word from the bank. */
  tone: Schema.Literals(["warm", "accent", "plain"]),
  line: Schema.String,
  sentence: Schema.optional(Schema.String),
});
export type PracticeWord = typeof PracticeWord.Type;

/** The passage on the table and the one after it, fetched while this one is read. */
export const Deck = Schema.Struct({
  passage: Schema.Option(Passage),
  /** Idle: nothing has been asked for yet. */
  status: Schema.Literals(["Idle", "Loading", "Ready", "Failed"]),
  /** Passages read lately, so the next isn't one of them. */
  recent: Schema.Array(Schema.String),
  /** Counts the loads asked for. Each reply carries its number, and one nobody waits for is dropped. */
  loads: Schema.Number,
  /** The load whose passage goes on the table. */
  awaited: Schema.Option(Schema.Number),
  upcoming: Schema.Option(Schema.Struct({ band: Band, load: Schema.Number, passage: Schema.Option(Passage) })),
});
export type Deck = typeof Deck.Type;

/** What can be heard: the reader's own take, or the voice reading a passage. */
export const Sound = defineTaggedUnion({
  Mine: { clip: Recording },
  Voice: { text: Schema.String },
});
export type Sound = typeof Sound.Type;

export const Playing = Schema.Struct({
  /** Counts what was played, so the end of an earlier sound can't stop this one. */
  play: Schema.Number,
  sound: Sound,
  /** Sound has begun; until then the voice is being made. */
  ready: Schema.Boolean,
});

/** One thing playing at a time; pressing what's playing stops it. */
export const Listen = Schema.Struct({ playing: Schema.Option(Playing), plays: Schema.Number, error: Schema.String });

/** Who the microphone is recording for. */
export const MicUse = Schema.Literals(["reading", "word"]);
export type MicUse = typeof MicUse.Type;

/** The microphone. Anything but Idle holds it open; Idle lets it go. */
export const Mic = defineTaggedUnion({
  Idle: {},
  Starting: { take: Schema.Number, use: MicUse },
  Recording: { take: Schema.Number, use: MicUse, seconds: Schema.Number },
  /** Stop was pressed and the recording is being closed. */
  Finishing: { take: Schema.Number, use: MicUse, seconds: Schema.Number },
});
export type Mic = typeof Mic.Type;

export const Attempt = defineTaggedUnion({
  Idle: {},
  Checking: {},
  Done: { ok: Schema.Boolean, heard: Schema.String },
  Failed: { message: Schema.String },
});
export type Attempt = typeof Attempt.Type;

export const Lookup = defineTaggedUnion({
  Loading: {},
  Done: { info: WordInfo },
  Failed: { message: Schema.String },
});
export type Lookup = typeof Lookup.Type;

/** "Hear it" and "Try this word" for the one word shown, in a sheet or on the drill's card. */
export const Practising = Schema.Struct({
  /** Counts the words shown, so an answer about an earlier word is dropped. */
  id: Schema.Number,
  word: PracticeWord,
  attempt: Attempt,
  speaking: Schema.Boolean,
  lookup: Lookup,
});
export type Practising = typeof Practising.Type;

