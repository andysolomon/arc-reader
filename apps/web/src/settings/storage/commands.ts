/**
 * COMMANDS for Settings → Storage. Each ends in a Message, including when it fails.
 */
import { Effect, Option, Schema } from "effect";
import { Command } from "foldkit";
import { openBackup, planImport, type ImportPlan, type OpenedBackup } from "../../lib/audioBackup";
import { audioLimitFor, isAudioLimitChoice } from "../../lib/audioLimit";
import { audioCache } from "../../lib/db";
import { deviceStorage, keepStorage } from "../../lib/storage";
import { useLibrary } from "../../state/library";
import { useSettings } from "../../state/settings";
import { toast } from "../../state/toast";
import { Choice, Message } from "./model";

/** How much audio is saved, and what the browser says about this site's storage. */
export const Measure = Command.define("MeasureStorage", {
  messages: [Message.Measured],
  execute: Effect.promise(async () => {
    const [usage, device] = await Promise.all([audioCache.usage().catch(() => null), deviceStorage()]);
    return Message.Measured({ audio: Option.fromNullishOr(usage), device });
  }),
});

export const RemoveAudio = Command.define("RemoveDownloadedAudio", {
  messages: [Message.RemovedAudio, Message.FailedRemoveAudio],
  execute: Effect.tryPromise(async () => {
    await audioCache.clear();
    const device = await deviceStorage();
    void useLibrary.getState().refresh();
    toast("Downloaded audio removed");
    return device;
  }).pipe(
    Effect.map((device) => Message.RemovedAudio({ device })),
    Effect.catch(() => Effect.sync(() => { toast("Couldn't remove the downloaded audio"); return Message.FailedRemoveAudio(); })),
  ),
});

export const SetLimit = Command.define("SetAudioLimit", {
  args: { choice: Choice },
  messages: [Message.CompletedEffect],
  execute: ({ choice }) => Effect.sync(() => {
    if (isAudioLimitChoice(choice)) useSettings.getState().set("audioLimit", choice);
    return Message.CompletedEffect();
  }),
});

/** Ask the browser to keep this site's storage when space runs low. */
export const KeepStorage = Command.define("KeepStorage", {
  args: { native: Schema.Boolean },
  messages: [Message.KeptStorage],
  execute: ({ native }) => Effect.promise(async () => {
    const kept = await keepStorage();
    if (!kept) toast(native ? "This device didn't allow it" : "The browser didn't allow it. It usually does once ReadAloud is installed as an app.", 6000);
    return Message.KeptStorage({ kept });
  }),
});

/** Open the file picker the Choose file button stands for. */
export const ClickFileInput = Command.define("ClickBackupInput", {
  args: { id: Schema.String },
  messages: [Message.CompletedEffect],
  execute: ({ id }) => Effect.sync(() => { document.getElementById(id)?.click(); return Message.CompletedEffect(); }),
});

/** Read a backup file and work out what loading it would add here. */
export const OpenBackupFile = Command.define("OpenBackupFile", {
  args: { file: Schema.instanceOf(File) },
  messages: [Message.OpenedBackup, Message.FailedOpenBackup],
  execute: ({ file }) =>
    Effect.tryPromise(async () => {
      const backup = await openBackup(file);
      const plan = await planImport(backup);
      return { backup, plan };
    }).pipe(
      Effect.map(({ backup, plan }) => Message.OpenedBackup({
        backup, plan,
        file: { title: backup.manifest.title, voices: [...new Set(Object.values(backup.manifest.voices))], clips: backup.manifest.clips.length, createdAt: backup.manifest.createdAt ?? 0 },
        summary: { clips: plan.clips.length, bytes: plan.bytes, present: plan.present, known: plan.known, documents: plan.documents.length, firstTitles: plan.documents.slice(0, 2).map((d) => d.title) },
      })),
      Effect.catch((error) => Effect.sync(() => { toast(error.cause instanceof Error ? error.cause.message : "Couldn't read that file."); return Message.FailedOpenBackup(); })),
    ),
});

/** The audio saved here and the most this device keeps, which the loaded audio counts against. */
export const MeasureRoom = Command.define("MeasureImportRoom", {
  args: { choice: Choice },
  messages: [Message.MeasuredRoom, Message.CompletedEffect],
  execute: ({ choice }) =>
    Effect.tryPromise(() => Promise.all([audioCache.usage(), deviceStorage()])).pipe(
      Effect.map(([usage, storage]) => Message.MeasuredRoom({ used: usage.bytes, limit: audioLimitFor(storage.allowed, isAudioLimitChoice(choice) ? choice : 1) })),
      Effect.catch(() => Effect.succeed(Message.CompletedEffect())),
    ),
});

export const Toast = Command.define("StorageToast", {
  args: { message: Schema.String, ms: Schema.Number },
  messages: [Message.CompletedEffect],
  execute: ({ message, ms }) => Effect.sync(() => { toast(message, ms || undefined); return Message.CompletedEffect(); }),
});

export const RefreshLibrary = Command.define("StorageRefreshLibrary", {
  messages: [Message.CompletedEffect],
  execute: Effect.sync(() => { void useLibrary.getState().refresh(); return Message.CompletedEffect(); }),
});

export type Backup = OpenedBackup;
export type Plan = ImportPlan;
