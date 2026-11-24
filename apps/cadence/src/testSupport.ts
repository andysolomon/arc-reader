/** Fixtures for the tests: a start Model, a passage, and a judged take of it. Nothing here ships. */
import { Option } from "effect";
import { hearReading } from "@readaloud/practice/hear";
import { feedback, scoreReading } from "@readaloud/practice/score";
import { tokens } from "@readaloud/practice/words";
import { CompletedHousekeeping } from "./testSupport.housekeeping";
import type { Flags, Model, Passage, Result } from "./model";
import { emptyModel } from "./update";

export { CompletedHousekeeping };

export const TODAY = "2026-11-23";
/** Noon on TODAY, local time. */
export const NOW = new Date(2026, 10, 23, 12).getTime();

export const flags = (stored: unknown = null): Flags => ({ stored, today: TODAY, coarsePointer: true });

export const PASSAGE: Passage = {
  id: "fox", band: "9-12", title: "The Fox", url: "https://example.test/fox", source: "public-domain", author: "Anon",
  text: "The quick brown fox jumps over the lazy dog, and the dog does not mind at all.",
};
export const NEXT: Passage = { ...PASSAGE, id: "hare", title: "The Hare", text: "The hare ran far ahead of the tortoise and then lay down to sleep in the sun." };
export const THIRD: Passage = { ...PASSAGE, id: "crow", title: "The Crow", text: "A thirsty crow found a pitcher with a little water at the bottom of it." };

/** What the speech server "heard": fox → box, and no "lazy". */
export const TRANSCRIPT = "The quick brown box jumps over the dog, and the dog does not mind at all.";

/** The take of PASSAGE that TRANSCRIPT describes, scored as a 6-second reading. */
export function judged(passage: Passage = PASSAGE, transcript: string = TRANSCRIPT): Result {
  const hearing = hearReading(tokens(passage.text), [transcript]);
  const judgement = { words: hearing.words, prosody: { phrasing: 3, expression: 2, pace: 3 }, prosodyIssue: undefined, offScript: false };
  const score = scoreReading(judgement, 6);
  return { passage, judgement, score, speech: 6, phrase: feedback(score, 3), recording: new Blob(["take"], { type: "audio/webm" }) };
}

/** Home with PASSAGE on the table and NEXT already fetched behind it. */
export const home = (stored: unknown = null): Model => {
  const model = emptyModel(flags(stored));
  return {
    ...model,
    deck: { passage: Option.some(PASSAGE), status: "Ready", recent: [PASSAGE.id], loads: 2, awaited: Option.none(), upcoming: Option.some({ band: model.progress.band, load: 2, passage: Option.some(NEXT) }) },
  };
};
