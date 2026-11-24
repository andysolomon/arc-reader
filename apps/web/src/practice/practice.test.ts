/**
 * Browser-free tests for the Practice screen: Story drives `update`, Scene drives the view by
 * role and label, and the Command tests run Commands for real against a stubbed browser.
 */
import { Effect, Option } from "effect";
import { Scene, Story } from "foldkit";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { hearReading } from "@readaloud/practice/hear";
import { feedback, scoreReading } from "@readaloud/practice/score";
import { tokens } from "@readaloud/practice/words";
import { FinishRecording, FocusField, JudgeReading, LoadPassage, LookUpWord, MintReaderId, Navigate, PROGRESS_KEY, SaveProgress, StopPlayback } from "./commands";
import { Message, type Model, type Passage } from "./model";
import { managedResources } from "./subscriptions";
import { emptyModel, init, update } from "./update";
import { view } from "./view/practice";
import { FocusChecked, HoldDialog, PlaceUnder } from "./view/ui";

const TODAY = "2026-11-23";
const NOW = new Date(2026, 10, 23, 12).getTime();
const PASSAGE: Passage = { id: "fox", band: "9-12", title: "The Fox", url: "https://example.test/fox", source: "public-domain", author: "Anon", text: "The quick brown fox jumps over the lazy dog, and the dog does not mind at all." };
const NEXT: Passage = { ...PASSAGE, id: "hare", title: "The Hare", text: "The hare ran far ahead of the tortoise and then lay down to sleep in the sun." };
const recording = new Blob(["take"], { type: "audio/webm" });
const stopped = [StopPlayback, Message.CompletedStopPlayback()] as const;
const saved = [SaveProgress, Message.CompletedSaveProgress()] as const;
const INFO = { respelling: "FOKS", ipa: "/fɑks/", partOfSpeech: "noun", meaning: "A small wild dog.", root: null, rootMeaning: null, etymology: null };

const start = (stored: unknown = null): Model => init({ stored, today: TODAY }).model;
const micWanted = (model: Model) => Option.isSome(managedResources.mic.modelToMaybeRequirements(model));

/** The take of PASSAGE that hears fox as box and skips lazy. */
function judged() {
  const hearing = hearReading(tokens(PASSAGE.text), ["The quick brown box jumps over the dog, and the dog does not mind at all."]);
  const judgement = { words: hearing.words, prosody: { phrasing: 3, expression: 2, pace: 3 }, prosodyIssue: undefined, offScript: false };
  const score = scoreReading(judgement, 6);
  return { passage: PASSAGE, judgement, score, speech: 6, phrase: feedback(score, 3), recording };
}

/** Reading PASSAGE, with NEXT already fetched behind it. */
const reading = (): Model => ({
  ...start(),
  screen: { _tag: "Reading" },
  deck: { passage: Option.some(PASSAGE), status: "Ready", recent: ["fox"], loads: 2, awaited: Option.none(), upcoming: Option.some({ band: "9-12", load: 2, passage: Option.some(NEXT) }) },
});

describe("update", () => {
  test("opens on its start and fetches nothing until reading starts", () => {
    const { model, commands } = init({ stored: { version: 1, state: { band: "6-8", points: 5 } }, today: TODAY });
    expect(commands).toBeUndefined();
    expect(model.screen._tag).toBe("Start");
    expect(model.progress).toMatchObject({ band: "6-8", points: 5, readerName: "Reader" });
  });

  test("start, record, stop, judge: the round is kept and the results show its streak day", () => {
    const take = judged();
    Story.story(
      update,
      Story.given(start()),
      Story.message(Message.ClickedStartReading()),
      Story.Command.resolveAll(stopped, [LoadPassage, Message.LoadedPassage({ load: 1, passage: PASSAGE })], [LoadPassage, Message.LoadedPassage({ load: 2, passage: NEXT })]),
      Story.model((m: Model) => { expect(m.screen._tag).toBe("Reading"); expect(Option.getOrThrow(m.deck.passage).id).toBe("fox"); }),
      Story.message(Message.ClickedRecord()),
      Story.Command.resolve(...stopped),
      Story.message(Message.AcquiredMic({ take: 1 })),
      Story.message(Message.TickedRecording({ take: 1 })),
      Story.model((m: Model) => { expect(micWanted(m)).toBe(true); expect(m.reading.levels).toHaveLength(20); }),
      Story.message(Message.ClickedStopRecording()),
      Story.Command.resolve(FinishRecording, Message.RecordedTake({ take: 1, recording })),
      Story.model((m: Model) => { expect(m.screen).toEqual({ _tag: "Judging", take: 1, seconds: 1 }); expect(micWanted(m)).toBe(false); }),
      Story.Command.expectExact(JudgeReading({ take: 1, passage: PASSAGE, recording })),
      Story.Command.resolve(JudgeReading, Message.SucceededJudgeReading({ take: 1, ...take, at: NOW })),
      Story.Command.resolveAll(saved, stopped),
      Story.model((m: Model) => {
        expect(m.screen._tag).toBe("Results");
        if (m.screen._tag === "Results") expect(m.screen.result.streakDay).toBe(1);
        expect(Object.keys(m.progress.words).sort()).toEqual(["fox", "lazy"]);
        expect(m.progress.history[0]).toMatchObject({ passageId: "fox", at: NOW });
      }),
    );
  });

  test("Back during a check stops the judge, keeps the passage, and a late answer changes nothing", () => {
    const judging: Model = { ...reading(), screen: { _tag: "Judging", take: 1, seconds: 4 } };
    const back = update(judging, Message.ClickedBack());
    expect(back.model.screen._tag).toBe("Start");
    expect(back.commands?.map((c) => c.name)).toEqual(["StopPlayback", "JudgeReading.Interrupt"]);
    expect(Option.getOrThrow(back.model.deck.passage).id).toBe("fox");
    const late = update(back.model, Message.SucceededJudgeReading({ take: 1, ...judged(), at: NOW }));
    expect(late.model.progress.history).toHaveLength(0);
    expect(late.commands).toBeUndefined();
  });

  test("Back while a passage is loading drops that load", () => {
    const loading = update(start(), Message.ClickedStartReading()).model;
    const back = update(loading, Message.ClickedBack()).model;
    expect(back.deck.status).toBe("Idle");
    expect(update(back, Message.LoadedPassage({ load: 1, passage: PASSAGE })).model.deck.passage).toEqual(Option.none());
  });

  test("the level menu brings a passage at a new level, and leaves things alone at the same one", () => {
    const open = update(reading(), Message.ClickedLevelMenu()).model;
    expect(open.overlay._tag).toBe("LevelMenu");
    const same = update(open, Message.PickedLevelFromMenu({ band: "9-12" }));
    expect(same.model.overlay._tag).toBe("Closed");
    expect(same.commands).toBeUndefined();
    const other = update(open, Message.PickedLevelFromMenu({ band: "college" }));
    expect(other.model.progress.band).toBe("college");
    expect(other.model.deck.status).toBe("Loading");
    expect(other.commands?.map((c) => c.name)).toEqual(["SaveProgress", "StopPlayback", "LoadPassage"]);
  });

  test("an off-script take and a failed check go back to reading with words to show", () => {
    const judging: Model = { ...reading(), screen: { _tag: "Judging", take: 1, seconds: 4 } };
    expect(update(judging, Message.RejectedOffScript({ take: 1 })).model).toMatchObject({ screen: { _tag: "Reading" }, reading: { notice: expect.stringMatching(/didn't match the passage/) } });
    expect(update(judging, Message.FailedJudgeReading({ take: 1, error: "The speech server is busy." })).model).toMatchObject({ screen: { _tag: "Reading" }, reading: { error: "The speech server is busy." } });
  });

  test("a marked word toggles its popover, and only one word is open at a time", () => {
    const results: Model = { ...reading(), screen: { _tag: "Results", result: { ...judged(), streakDay: 1 } } };
    const foxIndex = 3;
    const open = update(results, Message.ClickedMarkedWord({ index: foxIndex }));
    expect(open.model.overlay).toEqual({ _tag: "Word", anchor: `mark-${foxIndex}` });
    expect(open.commands?.[0]).toMatchObject({ name: "LookUpWord", args: { word: "fox", sentence: PASSAGE.text } });
    expect(update(open.model, Message.ClickedMarkedWord({ index: foxIndex })).model.overlay._tag).toBe("Closed");
    expect(update(open.model, Message.DismissedOverlay()).model.practising).toEqual(Option.none());
    // A plain word isn't a mark: nothing opens.
    expect(update(results, Message.ClickedMarkedWord({ index: 0 })).model.overlay._tag).toBe("Closed");
  });

  test("the drill from the results goes back to them, and the bank's drill back to the start", () => {
    const result = { ...judged(), streakDay: 1 };
    Story.story(
      update,
      Story.given({ ...reading(), screen: { _tag: "Results", result } } satisfies Model),
      Story.message(Message.ClickedPractiseMissed()),
      Story.Command.resolveAll(stopped, [LookUpWord, Message.SucceededLookUpWord({ id: 1, info: INFO })]),
      Story.model((m: Model) => { expect(m.screen).toMatchObject({ _tag: "Drill", index: 0 }); expect(Option.getOrThrow(m.practising).word).toMatchObject({ word: "fox", label: "Mispronounced", tone: "warm" }); }),
      Story.message(Message.ClickedStopDrill()),
      Story.Command.resolve(...stopped),
      Story.model((m: Model) => { expect(m.screen._tag).toBe("Results"); }),
    );
    const banked: Model = { ...start(), progress: { ...start().progress, words: { hallow: { word: "hallow", missed: 2, clean: 0, lastAt: NOW } } } };
    const drilling = update(banked, Message.ClickedPractiseBank()).model;
    expect(Option.getOrThrow(drilling.practising).word).toMatchObject({ word: "hallow", label: "Missed 2 times", tone: "plain" });
    expect(update(drilling, Message.ClickedDrillNext()).model.screen._tag).toBe("Start");
  });

  test("Settings is opened by the React router, through the port", () => {
    expect(update(start(), Message.ClickedSettings()).commands?.map((c) => [c.name, c.args])).toEqual([["Navigate", { path: "/settings" }]]);
  });

  test("readers: Add waits for the minted id, then the new reader becomes current", () => {
    const open = update(start(), Message.ClickedChangeReader());
    expect(open.commands?.map((c) => c.name)).toEqual(["MintReaderId"]);
    const typed = update(open.model, Message.ChangedNewReader({ name: "Maya" })).model;
    expect(update(typed, Message.SubmittedNewReader()).commands).toBeUndefined();
    const minted = update(typed, Message.MintedReaderId({ id: "maya-1" })).model;
    const added = update(minted, Message.SubmittedNewReader());
    expect(added.model.progress).toMatchObject({ readerId: "maya-1", readerName: "Maya" });
    expect(added.model.overlay._tag).toBe("Closed");
    expect(added.commands?.map((c) => c.name)).toEqual(["SaveProgress"]);
  });
});

describe("view", () => {
  test("the start hides the word bank until there are words, then lists three and offers the rest", () => {
    Scene.scene({ update, view }, Scene.given(start()),
      Scene.expect(Scene.role("heading", { name: "Practice" })).toExist(),
      Scene.expect(Scene.role("radio", { name: /Grades 9–12/ })).toBeChecked(),
      Scene.expect(Scene.role("region", { name: "Words to practise" })).toBeAbsent(),
    );
    const words = Object.fromEntries(["one", "two", "three", "four"].map((w, i) => [w, { word: w, missed: i + 1, clean: 0, lastAt: NOW }]));
    Scene.scene({ update, view }, Scene.given({ ...start(), progress: { ...start().progress, words } } satisfies Model),
      Scene.expect(Scene.text("4 to go")).toExist(),
      Scene.expectAll(Scene.all.role("button", { name: /^(one|two|three|four)/ })).toHaveCount(3),
      Scene.click(Scene.role("button", { name: "Show all 4 words" })),
      Scene.expectAll(Scene.all.role("button", { name: /^(one|two|three|four)/ })).toHaveCount(4),
      Scene.click(Scene.role("button", { name: /^four/ })),
      Scene.Mount.resolve(PlaceUnder, Message.CompletedPlace()),
      Scene.expect(Scene.role("dialog", { name: "Practise “four”" })).toExist(),
      Scene.Command.resolve(LookUpWord, Message.SucceededLookUpWord({ id: 1, info: INFO })),
      Scene.expect(Scene.text("Say it: FOKS")).toExist(),
      Scene.Subscription.emit(Message.DismissedOverlay()),
      Scene.Mount.expectEnded(PlaceUnder),
      Scene.expect(Scene.role("dialog")).toBeAbsent(),
    );
  });

  test("reading: the passage, Listen, the level menu, and the record button through a take", () => {
    Scene.scene({ update, view }, Scene.given(reading()),
      Scene.expect(Scene.role("heading", { name: "Read this aloud" })).toExist(),
      Scene.expect(Scene.text(/^Public domain ·/)).toExist(),
      Scene.expect(Scene.role("button", { name: "Listen" })).toHaveAttr("aria-pressed", "false"),
      Scene.click(Scene.role("button", { name: "Level: Grades 9–12. Change level" })),
      Scene.Mount.resolve(FocusChecked, Message.CompletedFocus()),
      Scene.expect(Scene.role("menuitemradio", { name: /Grades 9–12/ })).toBeChecked(),
      Scene.Subscription.emit(Message.DismissedOverlay()),
      Scene.Mount.expectEnded(FocusChecked),
      Scene.click(Scene.role("button", { name: "Record" })),
      Scene.Command.resolve(...stopped),
      Scene.expect(Scene.role("button", { name: "Record" })).toBeDisabled(),
      Scene.ManagedResource.acquire(managedResources.mic, { take: 1 } as never),
      Scene.expect(Scene.role("status")).toHaveText("Recording · 0s"),
      Scene.expect(Scene.role("button", { name: "Listen" })).toBeDisabled(),
      Scene.expect(Scene.role("button", { name: "Another passage" })).toBeDisabled(),
    );
  });

  test("results without a judge key link Settings, and the link asks the router", () => {
    const result = { ...judged(), streakDay: 2, judgement: { ...judged().judgement, prosody: null, prosodyIssue: "no-key" } };
    Scene.scene({ update, view }, Scene.given({ ...reading(), screen: { _tag: "Results", result } } satisfies Model),
      Scene.expect(Scene.text(/day 2 of your streak/)).toExist(),
      Scene.expect(Scene.role("button", { name: "fox: mispronounced" })).toHaveAttr("aria-expanded", "false"),
      Scene.expect(Scene.role("button", { name: "lazy: skipped" })).toExist(),
      Scene.expect(Scene.role("link", { name: "Settings" })).toHaveAttr("href", "/settings"),
      Scene.click(Scene.role("link", { name: "Settings" })),
      Scene.Command.resolve(Navigate, Message.CompletedNavigate()),
      Scene.expect(Scene.role("button", { name: "Practise 2 words" })).toExist(),
    );
  });

  test("the readers dialog: Add waits for a name, Rename puts the cursor in its field", () => {
    Scene.scene({ update, view }, Scene.given(start()),
      Scene.click(Scene.role("button", { name: "Change reader" })),
      Scene.Command.resolve(MintReaderId, Message.MintedReaderId({ id: "new" })),
      Scene.Mount.resolve(HoldDialog, Message.CompletedHoldDialog()),
      Scene.expect(Scene.role("dialog", { name: "Readers" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Add" })).toBeDisabled(),
      Scene.type(Scene.label("New reader's name"), "Sam"),
      Scene.expect(Scene.role("button", { name: "Add" })).toBeEnabled(),
      Scene.click(Scene.role("button", { name: "Rename" })),
      Scene.Command.resolve(FocusField, Message.CompletedFocus()),
      Scene.expect(Scene.label("Reader's name")).toHaveValue("Reader"),
      Scene.click(Scene.role("button", { name: "Add" })),
      Scene.Mount.expectEnded(HoldDialog),
      Scene.Command.resolve(...saved),
      Scene.expect(Scene.text("Sam")).toExist(),
    );
  });
});

describe("commands", () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  test("progress is saved under ReadAloud's own key, in the form the React screen wrote", async () => {
    const { progress } = emptyModel({ stored: { version: 1, state: { band: "6-8", points: 3 } }, today: TODAY });
    expect(await Effect.runPromise(SaveProgress({ progress }).effect)).toEqual({ _tag: "CompletedSaveProgress" });
    const written = JSON.parse(kept.get(PROGRESS_KEY) ?? "null");
    expect(PROGRESS_KEY).toBe("readaloud:practice");
    expect(written).toMatchObject({ version: 2, state: { band: "6-8", points: 3, readerId: "reader-1" } });
  });

  test("a bundled passage at the level asked for", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    expect(await Effect.runPromise(LoadPassage({ band: "6-8", avoid: [], load: 4 }).effect)).toMatchObject({ _tag: "LoadedPassage", load: 4, passage: { title: "Peter Pan" } });
  });
});
