/**
 * Story tests for `update`: each sends Messages through it and names every Command it asks
 * for. Story refuses a new Message while a Command is unanswered, so no side effect goes
 * unaccounted for. Where two answers are in flight at once, `update` is called directly.
 */
import { Option } from "effect";
import { Story } from "foldkit";
import { describe, expect, test } from "vitest";
import { FinishRecording, FocusField, JudgeReading, JudgeWord, LoadPassage, LookUpWord, MintReaderId, SaveProgress, SpeakWord } from "./commands";
import { Message, type Model } from "./model";
import { managedResources } from "./subscriptions";
import { CompletedHousekeeping, NEXT, NOW, PASSAGE, THIRD, TODAY, flags, home, judged } from "./testSupport";
import { init, update } from "./update";

const { scrollToTop, scrollToPlace, stopPlayback } = CompletedHousekeeping;
const saved = [SaveProgress, Message.CompletedSaveProgress()] as const;
const micWanted = (model: Model) => Option.isSome(managedResources.mic.modelToMaybeRequirements(model));
const recording = new Blob(["take"], { type: "audio/webm" });

const INFO = { respelling: "FOKS", ipa: "/fɑks/", partOfSpeech: "noun", meaning: "A small wild dog.", root: null, rootMeaning: null, etymology: null };

describe("starting", () => {
  test("asks for a passage at the stored reader's level", () => {
    const stored = { version: 2, state: { band: "6-8", points: 12, streak: { days: 1, lastDay: TODAY }, history: [], words: {}, readerId: "a", readerName: "Andrew", others: {} } };
    const { model, commands } = init(flags(stored));
    expect(model.progress).toMatchObject({ band: "6-8", points: 12, readerName: "Andrew" });
    expect(model.deck.status).toBe("Loading");
    expect(commands).toHaveLength(1);
    expect(commands?.[0]).toMatchObject({ name: "LoadPassage", args: { band: "6-8", avoid: [], load: 1 } });
  });

  test("with nothing stored, one reader starts at Grades 9–12", () => {
    expect(init(flags()).model.progress).toMatchObject({ band: "9-12", readerId: "reader-1", readerName: "Reader", points: 0 });
  });

  test("progress stored before there were readers gains one, and a level that isn't one is dropped", () => {
    const old = init(flags({ version: 1, state: { band: "college", points: 40, streak: { days: 0, lastDay: null }, history: [], words: {} } })).model.progress;
    expect(old).toMatchObject({ band: "college", points: 40, readerId: "reader-1", readerName: "Reader", others: {} });
    expect(init(flags({ version: 2, state: { band: "grade-3", points: 5 } })).model.progress).toMatchObject({ band: "9-12", points: 5 });
  });
});

describe("the deck", () => {
  test("puts the loaded passage up and fetches the next one behind it, avoiding what was read", () => {
    Story.story(
      update,
      Story.given(init(flags()).model),
      Story.message(Message.LoadedPassage({ load: 1, passage: PASSAGE })),
      Story.model((m: Model) => { expect(m.deck.status).toBe("Ready"); expect(Option.getOrThrow(m.deck.passage).id).toBe("fox"); }),
      Story.Command.expectExact(LoadPassage({ band: "9-12", avoid: ["fox"], load: 2 })),
      Story.Command.resolve(LoadPassage, Message.LoadedPassage({ load: 2, passage: NEXT })),
      // The passage fetched ahead waits; it does not replace the one on the table.
      Story.model((m: Model) => { expect(Option.getOrThrow(m.deck.passage).id).toBe("fox"); }),
      Story.Command.expectNone(),
      // "Another passage" has it at once, and fetches the one after.
      Story.message(Message.ClickedAnotherPassage()),
      Story.model((m: Model) => { expect(m.deck.status).toBe("Ready"); expect(Option.getOrThrow(m.deck.passage).id).toBe("hare"); }),
      Story.Command.expectExact(LoadPassage({ band: "9-12", avoid: ["fox", "hare"], load: 3 })),
      Story.Command.resolve(LoadPassage, Message.LoadedPassage({ load: 3, passage: THIRD })),
    );
  });

  test("asked for another while the next is still being fetched, it waits for that same load", () => {
    const fetching = update(init(flags()).model, Message.LoadedPassage({ load: 1, passage: PASSAGE })).model;
    const waiting = update(fetching, Message.ClickedAnotherPassage());
    expect(waiting.commands).toEqual([]);
    expect(waiting.model.deck.status).toBe("Loading");
    const arrived = update(waiting.model, Message.LoadedPassage({ load: 2, passage: NEXT }));
    expect(Option.getOrThrow(arrived.model.deck.passage).id).toBe("hare");
    expect(arrived.commands?.map((c) => c.name)).toEqual(["LoadPassage"]);
  });

  test("a passage nobody is waiting for any more is dropped", () => {
    // The level changes while the first load is out: its answer must not land on the table.
    const first = init(flags()).model;
    const changed = update(first, Message.PickedBand({ band: "college" }));
    expect(changed.commands?.map((c) => c.name)).toEqual(["SaveProgress", "LoadPassage"]);
    const stale = update(changed.model, Message.LoadedPassage({ load: 1, passage: PASSAGE }));
    expect(stale.model.deck.status).toBe("Loading");
    expect(Option.isNone(stale.model.deck.passage)).toBe(true);
    expect(stale.commands).toBeUndefined();
  });

  test("a failed load keeps the last passage and says so", () => {
    const failed = update(init(flags()).model, Message.FailedLoadPassage({ load: 1 })).model;
    expect(failed.deck.status).toBe("Failed");
    expect(update(failed, Message.ClickedStartReading()).model.screen._tag).toBe("Tabs");
  });
});

describe("a reading", () => {
  const result = judged();

  test("record, stop, judge: the round is scored, kept, and its missed words banked", () => {
    Story.story(
      update,
      Story.given(home()),
      Story.message(Message.ClickedStartReading()),
      Story.Command.resolveAll(scrollToTop, stopPlayback),
      Story.message(Message.ClickedRecord()),
      Story.Command.resolve(...stopPlayback),
      Story.model((m: Model) => { expect(m.mic).toEqual({ _tag: "Starting", take: 1, use: "reading" }); expect(micWanted(m)).toBe(true); }),
      Story.message(Message.AcquiredMic({ take: 1 })),
      Story.message(Message.TickedRecording({ take: 1 })),
      Story.message(Message.TickedRecording({ take: 1 })),
      Story.message(Message.MeasuredMicLevel({ take: 1, level: 0.5 })),
      Story.model((m: Model) => { expect(m.mic).toMatchObject({ _tag: "Recording", seconds: 2 }); expect(m.reading.levels.at(-1)).toBe(0.5); expect(m.reading.levels).toHaveLength(42); }),
      Story.message(Message.ClickedStopRecording()),
      Story.Command.expectExact(FinishRecording({ take: 1 })),
      Story.Command.resolve(FinishRecording, Message.RecordedTake({ take: 1, recording })),
      // The microphone is let go as soon as the take is in hand.
      Story.model((m: Model) => { expect(micWanted(m)).toBe(false); expect(Option.getOrThrow(m.reading.judging)).toEqual({ take: 1, seconds: 2 }); }),
      Story.Command.expectExact(JudgeReading({ take: 1, passage: PASSAGE, recording })),
      Story.Command.resolve(JudgeReading, Message.SucceededJudgeReading({ take: 1, result, at: NOW })),
      Story.Command.resolveAll(saved, scrollToTop, stopPlayback),
      Story.model((m: Model) => {
        expect(m.screen._tag).toBe("Results");
        expect(m.progress.history).toHaveLength(1);
        expect(m.progress.history[0]).toMatchObject({ passageId: "fox", title: "The Fox", author: "Anon", accuracy: result.score.accuracy, at: NOW });
        expect(m.progress.streak).toEqual({ days: 1, lastDay: TODAY });
        expect(Object.keys(m.progress.words).sort()).toEqual(["fox", "lazy"]);
        expect(m.progress.points).toBe(result.score.points);
      }),
    );
  });

  test("the progress that is saved is the progress after the round", () => {
    const judging: Model = { ...home(), screen: { _tag: "Reading" }, reading: { ...home().reading, judging: Option.some({ take: 1, seconds: 6 }) } };
    const done = update(judging, Message.SucceededJudgeReading({ take: 1, result, at: NOW }));
    expect(done.commands?.find((c) => c.name === "SaveProgress")?.args).toEqual({ progress: done.model.progress });
  });

  test("a take that isn't the passage is not scored", () => {
    const judging: Model = { ...home(), screen: { _tag: "Reading" }, reading: { ...home().reading, judging: Option.some({ take: 1, seconds: 6 }) } };
    const rejected = update(judging, Message.RejectedOffScript({ take: 1 }));
    expect(rejected.model.reading.notice).toMatch(/didn't match the passage/);
    expect(Option.isNone(rejected.model.reading.judging)).toBe(true);
    expect(rejected.model.progress.history).toHaveLength(0);
    expect(rejected.commands).toBeUndefined();
  });

  test("cancelling stops the judge, and its answer changes nothing if it still arrives", () => {
    const judging: Model = { ...home(), screen: { _tag: "Reading" }, reading: { ...home().reading, judging: Option.some({ take: 1, seconds: 6 }) } };
    const cancelled = update(judging, Message.ClickedCancelJudging());
    expect(cancelled.commands?.map((c) => c.name)).toEqual(["JudgeReading.Interrupt"]);
    const late = update(cancelled.model, Message.SucceededJudgeReading({ take: 1, result, at: NOW }));
    expect(late.model.screen._tag).toBe("Reading");
    expect(late.model.progress.history).toHaveLength(0);
    expect(late.commands).toBeUndefined();
  });

  test("closing the screen mid-take lets the microphone go and drops the take", () => {
    const taking: Model = { ...home(), screen: { _tag: "Reading" }, takes: 1, mic: { _tag: "Recording", take: 1, use: "reading", seconds: 3 } };
    const closed = update(taking, Message.ClickedCloseReading());
    expect(closed.model.screen._tag).toBe("Tabs");
    expect(micWanted(closed.model)).toBe(false);
    // The take's file arriving late is ignored: nothing is judged.
    expect(update(closed.model, Message.RecordedTake({ take: 1, recording })).commands).toBeUndefined();
  });

  test("a microphone that can't be opened says why and can be tried again", () => {
    Story.story(
      update,
      Story.given({ ...home(), screen: { _tag: "Reading" } } satisfies Model),
      Story.message(Message.ClickedRecord()),
      Story.Command.resolve(...stopPlayback),
      Story.message(Message.FailedAcquireMic({ error: "Permission denied" })),
      Story.model((m: Model) => { expect(m.micError).toBe("Permission denied"); expect(m.mic._tag).toBe("Idle"); }),
      Story.message(Message.ClickedRecord()),
      Story.Command.resolve(...stopPlayback),
      Story.model((m: Model) => { expect(m.micError).toBe(""); expect(m.mic).toMatchObject({ _tag: "Starting", take: 2 }); }),
    );
  });

  test("the live coach marks the passage as the reader goes and keeps their place on screen", () => {
    const taking: Model = { ...home(), screen: { _tag: "Reading" }, takes: 1, mic: { _tag: "Recording", take: 1, use: "reading", seconds: 3 } };
    Story.story(
      update,
      Story.given(taking),
      Story.message(Message.HeardLive({ take: 1, segments: [{ start: 0, end: 2, text: "The quick brown box jumps over" }, { start: 2, end: 4, text: "the lazy dog, and the dog does" }] })),
      Story.Command.resolve(...scrollToPlace),
      Story.model((m: Model) => {
        expect(m.reading.live.words.find((w) => w.word === "fox")?.verdict).toBe("mispronounced");
        expect(m.reading.live.cursor).toBeGreaterThan(6);
        expect(m.reading.live.audioFrom).toBeGreaterThan(0);
      }),
      // A transcript for a take that is over changes nothing.
      Story.message(Message.HeardLive({ take: 9, segments: [{ start: 0, end: 2, text: "The quick" }, { start: 2, end: 3, text: "brown fox" }] })),
      Story.Command.expectNone(),
    );
  });
});

describe("the voice", () => {
  test("pressing what is playing stops it, and an earlier sound's end can't stop a later one", () => {
    Story.story(
      update,
      Story.given(home()),
      Story.message(Message.ClickedListen({ kind: "voice" })),
      Story.model((m: Model) => { expect(Option.getOrThrow(m.listen.playing)).toMatchObject({ play: 1, ready: false, sound: { _tag: "Voice", text: PASSAGE.text } }); }),
      Story.message(Message.StartedPlayback({ play: 1 })),
      Story.model((m: Model) => { expect(Option.getOrThrow(m.listen.playing).ready).toBe(true); }),
      Story.message(Message.ClickedListen({ kind: "voice" })),
      Story.model((m: Model) => { expect(Option.isNone(m.listen.playing)).toBe(true); }),
      Story.message(Message.ClickedListen({ kind: "voice" })),
      Story.message(Message.EndedPlayback({ play: 1 })),
      Story.model((m: Model) => { expect(Option.getOrThrow(m.listen.playing).play).toBe(2); }),
      Story.message(Message.FailedPlayback({ play: 2, error: "This device couldn't play the audio." })),
      Story.model((m: Model) => { expect(Option.isNone(m.listen.playing)).toBe(true); expect(m.listen.error).toBe("This device couldn't play the audio."); }),
    );
  });

  test("in the results, the reader's own take plays at once and the voice reads the passage that was read", () => {
    const results: Model = { ...home(), screen: { _tag: "Results", result: judged(THIRD, THIRD.text) } };
    const mine = update(results, Message.ClickedListen({ kind: "mine" })).model;
    expect(Option.getOrThrow(mine.listen.playing)).toMatchObject({ ready: true, sound: { _tag: "Mine" } });
    const voice = update(mine, Message.ClickedListen({ kind: "voice" })).model;
    expect(Option.getOrThrow(voice.listen.playing)).toMatchObject({ play: 2, ready: false, sound: { _tag: "Voice", text: THIRD.text } });
  });
});

describe("practising a word", () => {
  const banked: Model = { ...home(), tab: "words", progress: { ...home().progress, words: { fox: { word: "fox", missed: 1, clean: 2, lastAt: NOW } } } };

  test("try a word: a clean read counts toward mastering it, and is kept", () => {
    Story.story(
      update,
      Story.given(banked),
      Story.message(Message.ClickedBankWord({ key: "fox" })),
      Story.Command.expectExact(LookUpWord({ id: 1, word: "fox", sentence: undefined })),
      Story.Command.resolve(LookUpWord, Message.SucceededLookUpWord({ id: 1, info: INFO })),
      Story.message(Message.ClickedHearWord()),
      Story.Command.expectExact(SpeakWord({ id: 1, word: "fox" })),
      Story.Command.resolve(SpeakWord, Message.CompletedSpeakWord({ id: 1 })),
      Story.message(Message.ClickedTryWord()),
      Story.Command.resolve(...stopPlayback),
      Story.model((m: Model) => { expect(m.mic).toEqual({ _tag: "Starting", take: 1, use: "word" }); }),
      Story.message(Message.AcquiredMic({ take: 1 })),
      // The same button stops the take.
      Story.message(Message.ClickedTryWord()),
      Story.Command.expectExact(FinishRecording({ take: 1 })),
      Story.Command.resolve(FinishRecording, Message.RecordedTake({ take: 1, recording })),
      Story.Command.expectExact(JudgeWord({ id: 1, word: "fox", recording })),
      Story.model((m: Model) => { expect(Option.getOrThrow(m.practising).attempt._tag).toBe("Checking"); expect(micWanted(m)).toBe(false); }),
      Story.Command.resolve(JudgeWord, Message.SucceededJudgeWord({ id: 1, result: "correct", heard: "fox", at: NOW })),
      Story.Command.resolve(...saved),
      Story.model((m: Model) => {
        expect(Option.getOrThrow(m.practising).attempt).toEqual({ _tag: "Done", ok: true, heard: "fox" });
        expect(m.progress.words.fox).toMatchObject({ clean: 3, missed: 1 });
      }),
    );
  });

  test("a miss is told, not counted, and an unclear take asks for another", () => {
    const checking = update(update(banked, Message.ClickedBankWord({ key: "fox" })).model, Message.ClickedTryWord()).model;
    const taken = update(update({ ...checking, mic: { _tag: "Finishing", take: 1, use: "word", seconds: 1 } }, Message.RecordedTake({ take: 1, recording })).model,
      Message.SucceededJudgeWord({ id: 1, result: "wrong", heard: "box", at: NOW }));
    expect(Option.getOrThrow(taken.model.practising).attempt).toEqual({ _tag: "Done", ok: false, heard: "box" });
    expect(taken.model.progress.words.fox).toMatchObject({ clean: 2, missed: 1 });
    expect(taken.commands).toBeUndefined();
    const unsure = update({ ...taken.model, practising: Option.map(taken.model.practising, (p) => ({ ...p, attempt: { _tag: "Checking" as const } })) },
      Message.SucceededJudgeWord({ id: 1, result: "unsure", heard: "", at: NOW }));
    expect(Option.getOrThrow(unsure.model.practising).attempt).toEqual({ _tag: "Failed", message: "Nothing was heard clearly. Try once more." });
  });

  test("an answer about a word whose sheet has closed is dropped", () => {
    const open = update(banked, Message.ClickedBankWord({ key: "fox" })).model;
    const closed = update({ ...open, mic: { _tag: "Recording", take: 1, use: "word", seconds: 1 } }, Message.DismissedSheet()).model;
    expect(Option.isNone(closed.practising)).toBe(true);
    expect(micWanted(closed)).toBe(false);
    const late = update(closed, Message.SucceededJudgeWord({ id: 1, result: "correct", heard: "fox", at: NOW }));
    expect(late.model.progress.words.fox?.clean).toBe(2);
    expect(late.commands).toBeUndefined();
  });

  test("the drill goes word by word, each with its own look-up, and returns to the results it began from", () => {
    const result = judged();
    Story.story(
      update,
      Story.given({ ...home(), screen: { _tag: "Results", result } } satisfies Model),
      Story.message(Message.ClickedPractiseMissed()),
      Story.Command.resolveAll(scrollToTop, stopPlayback, [LookUpWord, Message.SucceededLookUpWord({ id: 1, info: INFO })]),
      Story.model((m: Model) => { expect(m.screen).toMatchObject({ _tag: "Drill", index: 0 }); expect(Option.getOrThrow(m.practising).word.word).toBe("fox"); }),
      Story.message(Message.ClickedDrillPrevious()),
      Story.Command.expectNone(),
      Story.message(Message.ClickedDrillNext()),
      Story.Command.resolveAll(stopPlayback, [LookUpWord, Message.FailedLookUpWord({ id: 2, error: "Couldn't look this word up right now." })]),
      Story.model((m: Model) => {
        expect(m.screen).toMatchObject({ _tag: "Drill", index: 1 });
        expect(Option.getOrThrow(m.practising)).toMatchObject({ id: 2, word: { word: "lazy" }, lookup: { _tag: "Failed" } });
      }),
      // The last word's "Finish" goes back.
      Story.message(Message.ClickedDrillNext()),
      Story.Command.resolveAll(scrollToTop, stopPlayback),
      Story.model((m: Model) => { expect(m.screen._tag).toBe("Results"); expect(Option.isNone(m.practising)).toBe(true); }),
    );
  });
});

describe("readers", () => {
  const two: Model = {
    ...home(),
    progress: {
      ...home().progress, readerId: "a", readerName: "Andrew", points: 1240,
      others: { maya: { name: "Maya", band: "college", points: 310, streak: { days: 0, lastDay: null }, history: [], words: {} } },
    },
  };

  test("a new reader isn't added before their id has been minted", () => {
    // The id is still on its way when Add is pressed: Story can't hold a Command open, so `update` is called directly.
    const open = update(two, Message.ClickedReaders());
    expect(open.commands?.map((c) => c.name)).toEqual(["MintReaderId"]);
    const early = update(update(open.model, Message.ChangedNewReader({ name: "Sam" })).model, Message.SubmittedNewReader());
    expect(early.model.progress.readerName).toBe("Andrew");
    expect(early.commands).toBeUndefined();
  });

  test("a new reader starts from nothing at the current level, and can't be added twice", () => {
    Story.story(
      update,
      Story.given(two),
      Story.message(Message.ClickedReaders()),
      Story.Command.resolve(MintReaderId, Message.MintedReaderId({ id: "sam-1" })),
      Story.message(Message.ChangedNewReader({ name: "  Sam  " })),
      Story.message(Message.SubmittedNewReader()),
      Story.Command.resolveAll(saved, [LoadPassage, Message.LoadedPassage({ load: 3, passage: THIRD })]),
      Story.model((m: Model) => {
        expect(m.progress).toMatchObject({ readerId: "sam-1", readerName: "Sam", points: 0, band: "9-12" });
        expect(Object.keys(m.progress.others).sort()).toEqual(["a", "maya"]);
        expect(m.sheet._tag).toBe("Closed");
      }),
      // A second press of Add, after the sheet has closed, adds no one.
      Story.message(Message.SubmittedNewReader()),
      Story.Command.expectNone(),
      Story.model((m: Model) => { expect(Object.keys(m.progress.others)).toHaveLength(2); }),
    );
  });

  test("switching brings the other reader's level and a passage at it", () => {
    const switched = update({ ...two, sheet: { _tag: "Readers", adding: "", renaming: Option.none(), confirming: Option.none(), newId: Option.none() } }, Message.PickedReader({ id: "maya" }));
    expect(switched.model.progress).toMatchObject({ readerId: "maya", readerName: "Maya", band: "college", points: 310 });
    expect(switched.model.progress.others.a).toMatchObject({ name: "Andrew", points: 1240 });
    expect(switched.commands?.map((c) => c.name)).toEqual(["SaveProgress", "LoadPassage"]);
    expect(switched.commands?.[1]?.args).toMatchObject({ band: "college" });
  });

  test("removing asks twice, and renaming keeps a blank name out", () => {
    Story.story(
      update,
      Story.given(two),
      Story.message(Message.ClickedReaders()),
      Story.Command.resolve(MintReaderId, Message.MintedReaderId({ id: "new" })),
      Story.message(Message.ClickedRemoveReader({ id: "maya" })),
      Story.Command.expectNone(),
      Story.model((m: Model) => { expect(m.progress.others.maya).toBeDefined(); }),
      Story.message(Message.ClickedRemoveReader({ id: "maya" })),
      Story.Command.resolve(...saved),
      Story.model((m: Model) => { expect(m.progress.others).toEqual({}); }),
      Story.message(Message.ClickedRename()),
      Story.Command.resolve(FocusField, Message.CompletedFocus()),
      Story.message(Message.ChangedRename({ name: "   " })),
      Story.message(Message.SubmittedRename()),
      Story.Command.expectNone(),
      Story.message(Message.ChangedRename({ name: "Andy" })),
      Story.message(Message.SubmittedRename()),
      Story.Command.resolve(...saved),
      Story.model((m: Model) => { expect(m.progress.readerName).toBe("Andy"); }),
    );
  });
});
