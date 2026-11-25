/**
 * Browser-free tests for Settings → Storage: removing audio, the amount to keep, keeping storage,
 * and loading audio from a backup file, through Story and Scene.
 */
import { Option, Schema } from "effect";
import { Scene, Story } from "foldkit";
import { describe, expect, test } from "vitest";
import { KeepStorage, Measure, MeasureRoom, OpenBackupFile, RefreshLibrary, RemoveAudio, SetLimit, Toast } from "./commands";
import { Dialog, Message, type Model } from "./model";
import { BACKUP_INPUT_ID, init, update } from "./update";
import { HoldStorageDialog, view } from "./view";

const GB = 1024 ** 3;
const measured = (bytes: number, clips = 12, allowed = 40 * GB): Model =>
  update(init().model, Message.Measured({ audio: Option.some({ clips, bytes }), device: { used: bytes + 50_000_000, allowed, kept: false } })).model;

const FILE = { title: "Moby-Dick", voices: ["Easton"], clips: 30, createdAt: Date.UTC(2026, 10, 1) };
const SUMMARY = { clips: 20, bytes: 300_000_000, present: 10, known: 1, documents: 2, firstTitles: ["Typee", "Omoo"] };
const opened = (model: Model): Model =>
  update(model, Message.OpenedBackup({ backup: { id: "b" }, plan: { id: "p" }, file: FILE, summary: SUMMARY })).model;

describe("update", () => {
  test("opening measures what's saved; Remove asks first and sends one removal", () => {
    expect(init().commands?.map((c) => c.name)).toEqual(["MeasureStorage"]);
    Story.story(
      update,
      Story.given(measured(2 * GB)),
      Story.message(Message.ClickedRemove()),
      Story.model((model: Model) => expect(model.dialog).toEqual(Dialog.ConfirmRemove())),
      Story.message(Message.ClickedConfirmRemove()),
      Story.Command.expectExact(RemoveAudio()),
      Story.Command.resolve(RemoveAudio, Message.RemovedAudio({ device: { used: 1, allowed: 40 * GB, kept: false } })),
      Story.model((model: Model) => {
        expect(model.dialog._tag).toBe("Closed");
        expect(model.audio).toEqual(Option.some({ clips: 0, bytes: 0 }));
      }),
    );
    // A second press while removing sends nothing more.
    const removing = update(update(measured(2 * GB), Message.ClickedRemove()).model, Message.ClickedConfirmRemove()).model;
    expect(update(removing, Message.ClickedConfirmRemove()).commands ?? []).toEqual([]);
    // Nothing saved: nothing to ask about.
    expect(update(measured(0, 0), Message.ClickedRemove()).model.dialog._tag).toBe("Closed");
  });

  test("a smaller amount than what's saved asks first; one that fits is saved at once", () => {
    const big = update(measured(3 * GB), Message.ChangedStores({ choice: 5, paid: true, native: false })).model;
    const asked = update(big, Message.ClickedChoice({ choice: 2 }));
    expect(asked.commands ?? []).toEqual([]);
    expect(asked.model.dialog).toEqual(Dialog.Shrink({ choice: 2 }));
    const confirmed = update(asked.model, Message.ClickedConfirmShrink());
    expect(confirmed.commands?.map((c) => [c.name, c.args])).toEqual([["SetAudioLimit", { choice: 2 }]]);
    expect(update(big, Message.ClickedChoice({ choice: 10 })).commands?.map((c) => c.args)).toEqual([{ choice: 10 }]);
    // The choice already in force does nothing.
    expect(update(big, Message.ClickedChoice({ choice: 5 })).commands ?? []).toEqual([]);
    void SetLimit;
  });

  test("Turn on asks the browser once and shows the answer", () => {
    const asking = update(measured(GB), Message.ClickedKeep());
    expect(asking.commands?.map((c) => [c.name, c.args])).toEqual([["KeepStorage", { native: false }]]);
    expect(update(asking.model, Message.ClickedKeep()).commands ?? []).toEqual([]);
    const kept = update(asking.model, Message.KeptStorage({ kept: true })).model;
    expect([kept.asking, kept.device.kept]).toEqual([false, true]);
    void KeepStorage;
  });

  test("a chosen file is opened once, then the room for it is measured", () => {
    const chose = update(measured(GB), Message.ClickedChooseFile());
    expect(chose.commands?.map((c) => [c.name, c.args])).toEqual([["ClickBackupInput", { id: BACKUP_INPUT_ID }]]);
    const file = new File(["zip"], "audio.zip");
    const reading = update(measured(GB), Message.ChoseBackup({ file: Option.some(file) }));
    expect(reading.commands?.map((c) => c.name)).toEqual(["OpenBackupFile"]);
    expect(update(reading.model, Message.ChoseBackup({ file: Option.some(file) })).commands ?? []).toEqual([]);
    const open = update(reading.model, Message.OpenedBackup({ backup: {}, plan: {}, file: FILE, summary: SUMMARY }));
    expect(open.commands?.map((c) => c.name)).toEqual(["MeasureImportRoom"]);
    expect(open.model.reading).toBe(false);
    void OpenBackupFile; void MeasureRoom;
  });

  test("loading counts up, finishes with a toast and a fresh measure, and a stopped load's late messages are dropped", () => {
    Story.story(
      update,
      Story.given(opened(measured(GB))),
      Story.message(Message.ClickedLoad()),
      Story.model((model: Model) => expect(Option.getOrThrow(model.opened).loading).toEqual(Option.some({ job: 1, done: 0, total: 20 }))),
      Story.message(Message.ProgressedLoad({ job: 1, done: 5, total: 20 })),
      Story.model((model: Model) => expect(Option.getOrThrow(model.opened).loading).toEqual(Option.some({ job: 1, done: 5, total: 20 }))),
      // A second press while loading does nothing; so does Cancel or Escape.
      Story.message(Message.ClickedLoad()),
      Story.message(Message.DismissedDialog()),
      Story.message(Message.ClickedCancelLoad()),
      Story.model((model: Model) => expect(model.jobs).toBe(1)),
      Story.message(Message.FinishedLoad({ job: 1, clips: 20, bytes: 300_000_000, documents: 2, damaged: 1 })),
      Story.Command.expectExact(RefreshLibrary(), Toast({ message: "Loaded 20 passages · 286 MB · added 2 documents · 1 damaged passage skipped", ms: 6000 }), Measure()),
      Story.Command.resolveAll([RefreshLibrary, Message.CompletedEffect()], [Toast, Message.CompletedEffect()], [Measure, Message.Measured({ audio: Option.some({ clips: 32, bytes: GB }), device: {} })]),
      Story.model((model: Model) => expect(Option.isNone(model.opened)).toBe(true)),
    );
    const stopped = update(update(opened(measured(GB)), Message.ClickedLoad()).model, Message.ClickedStopLoad());
    expect(stopped.commands?.map((c) => [c.name, c.args])).toEqual([["StorageRefreshLibrary", undefined], ["StorageToast", { message: "Stopped loading. The audio loaded so far stays.", ms: 0 }], ["MeasureStorage", undefined]]);
    expect(update(stopped.model, Message.FinishedLoad({ job: 1, clips: 1, bytes: 1, documents: 0, damaged: 0 })).commands ?? []).toEqual([]);
    const full = update(update(opened(measured(GB)), Message.ClickedLoad()).model, Message.FailedLoad({ job: 1, reason: "full", error: "" }));
    expect(full.commands?.[1]?.args).toEqual({ message: "This device ran out of space. The audio loaded so far stays.", ms: 6000 });
  });

  test("every message the section sends fits its schema", () => {
    const is = Schema.is(Message);
    expect(is(Message.OpenedBackup({ backup: new Map(), plan: { clips: [] }, file: FILE, summary: SUMMARY }))).toBe(true);
    expect(is(Message.Measured({ audio: Option.none(), device: {} }))).toBe(true);
    expect(is(Message.ChoseBackup({ file: Option.none() }))).toBe(true);
  });
});

describe("view", () => {
  test("the rows, the amounts to keep, and Remove asking first", () => {
    Scene.scene({ update, view }, Scene.given(update(measured(2 * GB), Message.ChangedStores({ choice: 5, paid: true, native: false })).model),
      Scene.expect(Scene.role("region", { name: "Storage" })).toExist(),
      Scene.expect(Scene.text("12 passages saved to replay and to listen offline.")).toExist(),
      Scene.expect(Scene.role("radio", { name: "5 GB" })).toHaveAttr("aria-checked", "true"),
      Scene.expect(Scene.role("radio", { name: "Max" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Turn on" })).toExist(),
      Scene.click(Scene.role("button", { name: "Remove" })),
      Scene.Mount.resolve(HoldStorageDialog(), Message.CompletedHoldDialog()),
      Scene.expect(Scene.role("dialog", { name: "Remove downloaded audio?" })).toExist(),
      Scene.expect(Scene.text("2 GB of saved audio is removed from this device. Your documents and your place in each stay. Listening again makes or downloads the audio again, and paid voices bill for it again.")).toExist(),
      Scene.click(Scene.role("button", { name: "Cancel" })),
      Scene.Mount.expectEnded(HoldStorageDialog),
      Scene.expect(Scene.role("dialog", { name: "Remove downloaded audio?" })).toBeAbsent(),
    );
  });

  test("the Load audio dialog: what's new, the documents to add, and the room left", () => {
    const withRoom = update(opened(measured(GB)), Message.MeasuredRoom({ used: 900_000_000, limit: GB })).model;
    Scene.scene({ update, view }, Scene.given(withRoom),
      Scene.Mount.resolve(HoldStorageDialog(), Message.CompletedHoldDialog()),
      Scene.expect(Scene.role("dialog", { name: "Load audio" })).toExist(),
      Scene.expect(Scene.text("Moby-Dick")).toExist(),
      Scene.expect(Scene.text("20 passages · 286 MB")).toExist(),
      Scene.expect(Scene.role("checkbox")).toHaveAttr("checked", "true"),
      Scene.expect(Scene.text("To stay under 1 GB, about 120 MB of the oldest audio on this device is removed.")).toExist(),
      Scene.click(Scene.role("button", { name: "Load audio" })),
      Scene.expect(Scene.role("progressbar", { name: "Loading audio" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Cancel" })).toHaveAttr("disabled", "true"),
    );
  });
});
