/**
 * Scene tests for the views: each finds controls by role and label, the way a reader (or a
 * screen reader) does, so an unlabelled control fails here. No browser: what a sheet's Mount
 * does to the page, and how the screens look, are checked by the Playwright suite.
 */
import { Option } from "effect";
import { Scene } from "foldkit";
import { describe, test } from "vitest";
import { FinishRecording, FocusField, JudgeReading, LoadPassage, LookUpWord, MintReaderId, SaveProgress } from "./commands";
import { view } from "./main";
import type { MicHandle } from "@readaloud/practice/mic";
import { Message, type Model } from "./model";
import { managedResources } from "./subscriptions";
import { CompletedHousekeeping, NEXT, NOW, PASSAGE, THIRD, TODAY, flags, home, judged } from "./testSupport";
import { init, update } from "./update";
import { HoldSheet } from "./view/ui";

const { scrollToTop, stopPlayback } = CompletedHousekeeping;
const app = { update, view };
const recording = new Blob(["take"], { type: "audio/webm" });
const mic = { take: 1 } as MicHandle;
const INFO = { respelling: "FOKS", ipa: "/fɑks/", partOfSpeech: "noun", meaning: "A small wild dog.", root: "Old English fox", rootMeaning: null, etymology: null };

describe("home", () => {
  test("says a passage is being found, then shows it and lets the reader start", () => {
    Scene.scene(
      app,
      Scene.given(init(flags()).model),
      Scene.expect(Scene.role("status")).toHaveText("Finding a passage…"),
      Scene.expect(Scene.role("button", { name: "Start reading" })).toBeDisabled(),
      Scene.expect(Scene.role("button", { name: "Another passage" })).toBeDisabled(),
      Scene.Subscription.emit(Message.LoadedPassage({ load: 1, passage: PASSAGE })),
      Scene.Command.resolve(LoadPassage, Message.LoadedPassage({ load: 2, passage: NEXT })),
      Scene.expect(Scene.role("heading", { name: "The Fox" })).toExist(),
      Scene.expect(Scene.text("Anon · 17 words · about 5 sec")).toExist(),
      Scene.expect(Scene.role("radio", { name: "9–12" })).toBeChecked(),
      Scene.expect(Scene.role("img", { name: "No streak yet" })).toExist(),
      Scene.expect(Scene.role("button", { name: /^Words to practise\s*0$/ })).toExist(),
      Scene.click(Scene.role("button", { name: "Start reading" })),
      Scene.Command.resolveAll(scrollToTop, stopPlayback),
      Scene.expect(Scene.text("Ready when you are")).toExist(),
      Scene.expect(Scene.text("Tap to record, then read aloud")).toExist(),
    );
  });

  test("a passage that couldn't be loaded says so and offers another", () => {
    Scene.scene(
      app,
      Scene.given(update(init(flags()).model, Message.FailedLoadPassage({ load: 1 })).model),
      Scene.expect(Scene.role("status")).toHaveText("Couldn't load a passage. Try another."),
      Scene.expect(Scene.role("button", { name: "Start reading" })).toBeDisabled(),
      Scene.click(Scene.role("button", { name: "Another passage" })),
      Scene.expect(Scene.role("status")).toHaveText("Finding a passage…"),
      Scene.Command.resolve(LoadPassage, Message.LoadedPassage({ load: 2, passage: PASSAGE })),
      Scene.Command.resolve(LoadPassage, Message.LoadedPassage({ load: 3, passage: NEXT })),
      Scene.expect(Scene.role("heading", { name: "The Fox" })).toExist(),
    );
  });

  test("the voice button says it is preparing, then offers Stop, and a failure is announced", () => {
    Scene.scene(
      app,
      Scene.given(home()),
      Scene.click(Scene.role("button", { name: "Hear it first" })),
      Scene.expect(Scene.role("button", { name: "Preparing…" })).toHaveAttr("aria-pressed", "true"),
      Scene.Subscription.emit(Message.StartedPlayback({ play: 1 })),
      Scene.expect(Scene.role("button", { name: "Stop" })).toExist(),
      Scene.Subscription.emit(Message.FailedPlayback({ play: 1, error: "This device couldn't play the audio." })),
      Scene.expect(Scene.role("alert")).toHaveText("This device couldn't play the audio."),
      Scene.expect(Scene.role("button", { name: "Hear it first" })).toHaveAttr("aria-pressed", "false"),
    );
  });
});

describe("a reading", () => {
  const ready: Model = { ...home(), screen: { _tag: "Reading" } };
  const result = judged();

  test("ready, recording, checking, results: each state says what is happening", () => {
    Scene.scene(
      app,
      Scene.given(ready),
      Scene.expect(Scene.role("heading", { name: "Read aloud" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Level: Grades 9–12. Change level" })).toExist(),
      Scene.click(Scene.role("button", { name: "Start recording" })),
      Scene.Command.resolve(...stopPlayback),
      // The microphone is being opened: the button can't be pressed twice.
      Scene.expect(Scene.role("button", { name: "Start recording" })).toBeDisabled(),
      Scene.ManagedResource.acquire(managedResources.mic, mic),
      Scene.expect(Scene.role("status", { name: "Recording, 0 seconds" })).toExist(),
      Scene.expect(Scene.role("heading", { name: "Recording your reading" })).toExist(),
      Scene.expect(Scene.text("0 of 17")).toExist(),
      Scene.Subscription.emit(Message.TickedRecording({ take: 1 })),
      Scene.expect(Scene.role("status", { name: "Recording, 1 second" })).toHaveText("0:01"),
      Scene.click(Scene.role("button", { name: "Stop recording" })),
      Scene.Command.resolve(FinishRecording, Message.RecordedTake({ take: 1, recording })),
      Scene.expect(Scene.text("Listening to your reading…")).toExist(),
      Scene.expect(Scene.text("Your reading · 1 second")).toExist(),
      Scene.Command.resolve(JudgeReading, Message.SucceededJudgeReading({ take: 1, result, at: NOW })),
      Scene.Command.resolveAll([SaveProgress, Message.CompletedSaveProgress()], scrollToTop, stopPlayback),
      Scene.expect(Scene.text("Results")).toExist(),
      Scene.expect(Scene.role("img", { name: `${result.score.accuracy}% accuracy` })).toExist(),
      Scene.expect(Scene.role("button", { name: "fox: mispronounced" })).toHaveAttr("aria-expanded", "false"),
      Scene.expect(Scene.role("button", { name: "lazy: skipped" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Practise 2 words" })).toExist(),
      Scene.expect(Scene.role("img", { name: "Phrasing: mostly phrase groups" })).toExist(),
    );
  });

  test("a take that wasn't the passage, a judge that failed, and a refused microphone are each told", () => {
    const judging: Model = { ...ready, reading: { ...ready.reading, judging: Option.some({ take: 1, seconds: 4 }) } };
    Scene.scene(
      app,
      Scene.given(judging),
      Scene.Subscription.emit(Message.RejectedOffScript({ take: 1 })),
      Scene.expect(Scene.text("That recording didn't match the passage, so it wasn't scored. Read the passage aloud, then stop.")).toExist(),
      Scene.expect(Scene.text("Ready when you are")).toExist(),
    );
    Scene.scene(
      app,
      Scene.given(judging),
      Scene.Subscription.emit(Message.FailedJudgeReading({ take: 1, error: "The speech server is busy with other speech. Try again in a moment." })),
      Scene.expect(Scene.role("alert")).toHaveText("The speech server is busy with other speech. Try again in a moment."),
    );
    Scene.scene(
      app,
      Scene.given(ready),
      Scene.click(Scene.role("button", { name: "Start recording" })),
      Scene.Command.resolve(...stopPlayback),
      Scene.ManagedResource.failAcquire(managedResources.mic, "Permission denied"),
      Scene.expect(Scene.role("alert")).toHaveText("Permission denied"),
      Scene.expect(Scene.role("button", { name: "Start recording" })).toBeEnabled(),
    );
  });

  test("the level sheet brings a passage at the level picked", () => {
    Scene.scene(
      app,
      Scene.given(ready),
      Scene.click(Scene.role("button", { name: "Level: Grades 9–12. Change level" })),
      Scene.Mount.resolve(HoldSheet, Message.CompletedHoldSheet()),
      Scene.inside(Scene.role("dialog", { name: "Level" }),
        Scene.expect(Scene.role("radio", { name: /Grades 9–12/ })).toBeChecked(),
        Scene.click(Scene.role("radio", { name: /Advanced/ })),
      ),
      Scene.Mount.expectEnded(HoldSheet),
      Scene.Command.resolveAll([SaveProgress, Message.CompletedSaveProgress()], [LoadPassage, Message.LoadedPassage({ load: 3, passage: { ...THIRD, band: "advanced" } })]),
      Scene.Command.resolve(LoadPassage, Message.LoadedPassage({ load: 4, passage: { ...NEXT, band: "advanced" } })),
      Scene.expect(Scene.role("button", { name: "Level: Advanced. Change level" })).toExist(),
      Scene.expect(Scene.text("The Crow · Anon")).toExist(),
    );
  });
});

describe("words and history", () => {
  const progress = {
    ...home().progress, readerName: "Andrew", points: 1240, streak: { days: 4, lastDay: TODAY },
    history: [{ at: NOW, passageId: "peter-pan-all-children", band: "6-8" as const, accuracy: 94, wcpm: 133, phrasing: 3, points: 60 }, { at: NOW - 1000, passageId: "https://text.npr.org/1", band: "9-12" as const, accuracy: 88, wcpm: 120, phrasing: 2, points: 40, title: "A news story" }],
    words: { rightful: { word: "rightful", missed: 2, clean: 0, lastAt: NOW }, hallow: { word: "hallow", missed: 1, clean: 3, lastAt: NOW } },
  };

  test("empty: each list says what will be there", () => {
    Scene.scene(
      app,
      Scene.given({ ...home(), tab: "words" } satisfies Model),
      Scene.expect(Scene.text("Words you miss in a reading are kept here to practise.")).toExist(),
      Scene.click(Scene.role("tab", { name: "Mastered · 0" })),
      Scene.expect(Scene.text("Words you've read cleanly three times will show here.")).toExist(),
      Scene.click(Scene.role("button", { name: "History" })),
      Scene.Command.resolve(...scrollToTop),
      Scene.expect(Scene.text("Your readings will be listed here.")).toExist(),
    );
  });

  test("a banked word opens its sheet with how to say it; closing it leaves the bank", () => {
    Scene.scene(
      app,
      Scene.given({ ...home(), tab: "words", progress } satisfies Model),
      Scene.expect(Scene.role("tab", { name: "To practise · 1" })).toHaveAttr("aria-selected", "true"),
      Scene.expect(Scene.text("Missed 2 times · today")).toExist(),
      Scene.click(Scene.role("button", { name: /^rightful/ })),
      Scene.Mount.resolve(HoldSheet, Message.CompletedHoldSheet()),
      Scene.inside(Scene.role("dialog", { name: "Practise rightful" }),
        Scene.expect(Scene.text("Looking up the word…")).toExist(),
        Scene.expect(Scene.role("status")).toHaveText("Listen to it, then try just this word."),
      ),
      Scene.Command.resolve(LookUpWord, Message.SucceededLookUpWord({ id: 1, info: INFO })),
      Scene.inside(Scene.role("dialog", { name: "Practise rightful" }),
        Scene.expect(Scene.text("Say it: FOKS")).toExist(),
        Scene.expect(Scene.text("A small wild dog.")).toExist(),
        Scene.expect(Scene.role("button", { name: "Try this word" })).toBeEnabled(),
      ),
      // Escape, or a press outside the sheet.
      Scene.Subscription.emit(Message.DismissedSheet()),
      Scene.Mount.expectEnded(HoldSheet),
      Scene.expect(Scene.role("dialog")).toBeAbsent(),
      Scene.click(Scene.role("tab", { name: "Mastered · 1" })),
      Scene.expect(Scene.role("button", { name: /^hallow/ })).toExist(),
    );
  });

  test("history names each reading; only a bundled passage can be read again", () => {
    Scene.scene(
      app,
      Scene.given({ ...home(), tab: "history", progress } satisfies Model),
      Scene.expect(Scene.text("Andrew · Grades 9–12")).toExist(),
      Scene.expect(Scene.text("Today · J. M. Barrie")).toExist(),
      Scene.expect(Scene.text("A news story")).toExist(),
      Scene.expectAll(Scene.all.role("button", { name: /^Read again/ })).toHaveCount(1),
      Scene.click(Scene.role("button", { name: /^Read again: Peter Pan/ })),
      Scene.Command.resolveAll(scrollToTop, stopPlayback),
      Scene.expect(Scene.text("Peter Pan · J. M. Barrie")).toExist(),
    );
  });
});

describe("readers", () => {
  test("Add waits for a name, and renaming puts the cursor in the field", () => {
    Scene.scene(
      app,
      Scene.given(home()),
      Scene.click(Scene.role("button", { name: "Reading as Reader. Change reader" })),
      Scene.Command.resolve(MintReaderId, Message.MintedReaderId({ id: "new" })),
      Scene.Mount.resolve(HoldSheet, Message.CompletedHoldSheet()),
      Scene.expect(Scene.role("button", { name: "Add" })).toBeDisabled(),
      Scene.type(Scene.label("New reader's name"), "Sam"),
      Scene.expect(Scene.role("button", { name: "Add" })).toBeEnabled(),
      Scene.click(Scene.role("button", { name: "Rename" })),
      Scene.Command.expectExact(FocusField({ id: "reader-rename" })),
      Scene.Command.resolve(FocusField, Message.CompletedFocus()),
      Scene.expect(Scene.label("Reader's name")).toHaveValue("Reader"),
      Scene.click(Scene.role("button", { name: "Add" })),
      Scene.Mount.expectEnded(HoldSheet),
      Scene.Command.resolveAll([SaveProgress, Message.CompletedSaveProgress()], [LoadPassage, Message.LoadedPassage({ load: 3, passage: THIRD })]),
      Scene.expect(Scene.role("button", { name: "Reading as Sam. Change reader" })).toExist(),
    );
  });
});
