/**
 * UPDATE and INIT for Settings → Storage. Pure: what it wants done comes back as a Command.
 */
import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { AUDIO_CACHE_ROOM, audioLimitChoices, formatBytes as formatBytesLabel, limitFor } from "./limits";
import { ClickFileInput, KeepStorage, Measure, MeasureRoom, OpenBackupFile, RefreshLibrary, RemoveAudio, SetLimit, Toast } from "./commands";
import { Dialog, Message, type Model } from "./model";

type Return = Update.Return<Model, Message>;

/** The hidden file input the Choose file button opens. */
export const BACKUP_INPUT_ID = "storage-backup-file";

const plural = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

export const init = (): Return => ({
  model: { audio: Option.none(), device: {}, choice: 1, paid: false, native: false, dialog: Dialog.Closed(), removing: false, asking: false, reading: false, opened: Option.none(), jobs: 0 },
  commands: [Measure()],
});

/** The choice shown: a saved amount past what the browser now allows works out to the most it allows. */
export const shownChoice = (model: Model) => (audioLimitChoices(model.device.allowed).includes(model.choice as never) ? model.choice : "max");

/** Audio removed to fit a smaller amount: making room stops a little below it. */
export const removedFor = (model: Model, choice: number | string) =>
  Option.match(model.audio, { onNone: () => 0, onSome: (audio) => Math.max(0, audio.bytes - limitFor(model.device.allowed, choice) * AUDIO_CACHE_ROOM) });

const loading = (model: Model) => Option.exists(model.opened, (opened) => Option.isSome(opened.loading));

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ChangedStores: ({ choice, paid, native }) => ({ model: modifyFields(model, { choice: () => choice, paid: () => paid, native: () => native }) }),
    ChangedSavedAudio: () => ({ model, commands: [Measure()] }),
    Measured: ({ audio, device }) => ({ model: modifyFields(model, { audio: () => audio, device: () => device }) }),

    ClickedRemove: () => (Option.exists(model.audio, (a) => a.clips > 0) ? { model: modifyFields(model, { dialog: () => Dialog.ConfirmRemove() }) } : { model }),
    ClickedConfirmRemove: () => (model.removing ? { model } : { model: modifyFields(model, { removing: () => true }), commands: [RemoveAudio()] }),
    RemovedAudio: ({ device }) => ({ model: modifyFields(model, { removing: () => false, dialog: () => Dialog.Closed(), audio: () => Option.some({ clips: 0, bytes: 0 }), device: () => device }) }),
    FailedRemoveAudio: () => ({ model: modifyFields(model, { removing: () => false, dialog: () => Dialog.Closed() }) }),

    ClickedChoice: ({ choice }) => {
      if (choice === shownChoice(model)) return { model };
      const tooMuch = Option.exists(model.audio, (audio) => audio.bytes > limitFor(model.device.allowed, choice));
      return tooMuch ? { model: modifyFields(model, { dialog: () => Dialog.Shrink({ choice }) }) } : { model, commands: [SetLimit({ choice })] };
    },
    ClickedConfirmShrink: () =>
      model.dialog._tag === "Shrink" ? { model: modifyFields(model, { dialog: () => Dialog.Closed() }), commands: [SetLimit({ choice: model.dialog.choice })] } : { model },
    // Escape or the backdrop: a dialog closes unless it is busy.
    DismissedDialog: () => {
      if (Option.isSome(model.opened)) return loading(model) ? { model } : { model: modifyFields(model, { opened: () => Option.none() }) };
      return model.removing ? { model } : { model: modifyFields(model, { dialog: () => Dialog.Closed() }) };
    },

    ClickedKeep: () => (model.asking ? { model } : { model: modifyFields(model, { asking: () => true }), commands: [KeepStorage({ native: model.native })] }),
    KeptStorage: ({ kept }) => ({ model: modifyFields(model, { asking: () => false, device: (device) => ({ ...device, kept }) }) }),

    ClickedChooseFile: () => (model.reading ? { model } : { model, commands: [ClickFileInput({ id: BACKUP_INPUT_ID })] }),
    ChoseBackup: ({ file }) =>
      Option.isNone(file) || model.reading ? { model } : { model: modifyFields(model, { reading: () => true }), commands: [OpenBackupFile({ file: file.value })] },
    OpenedBackup: ({ backup, plan, file, summary }) => ({
      model: modifyFields(model, { reading: () => false, opened: () => Option.some({ backup, plan, file, summary, addDocuments: true, room: Option.none(), loading: Option.none() }) }),
      commands: [MeasureRoom({ choice: model.choice })],
    }),
    FailedOpenBackup: () => ({ model: modifyFields(model, { reading: () => false }) }),
    MeasuredRoom: ({ used, limit }) => ({ model: modifyFields(model, { opened: (opened) => Option.map(opened, (o) => ({ ...o, room: Option.some({ used, limit }) })) }) }),
    ToggledAddDocuments: () => (loading(model) ? { model } : { model: modifyFields(model, { opened: (opened) => Option.map(opened, (o) => ({ ...o, addDocuments: !o.addDocuments })) }) }),
    ClickedCancelLoad: () => (loading(model) ? { model } : { model: modifyFields(model, { opened: () => Option.none() }) }),

    // Loading runs as a Subscription while `loading` is set (subscriptions.ts).
    ClickedLoad: () => {
      if (Option.isNone(model.opened) || loading(model)) return { model };
      const job = model.jobs + 1;
      return { model: modifyFields(model, { jobs: () => job, opened: () => Option.map(model.opened, (o) => ({ ...o, loading: Option.some({ job, done: 0, total: o.summary.clips }) })) }) };
    },
    ProgressedLoad: ({ job, done, total }) => ({
      model: modifyFields(model, { opened: (opened) => Option.map(opened, (o) => (Option.exists(o.loading, (l) => l.job === job) ? { ...o, loading: Option.some({ job, done, total }) } : o)) }),
    }),
    FinishedLoad: ({ job, clips, bytes, documents, damaged }) => {
      if (!Option.exists(model.opened, (o) => Option.exists(o.loading, (l) => l.job === job))) return { model };
      const parts = [
        clips ? `Loaded ${plural(clips, "passage")} · ${formatBytesLabel(bytes)}` : "No new audio loaded",
        ...(documents ? [`added ${plural(documents, "document")}`] : []),
        ...(damaged ? [`${plural(damaged, "damaged passage")} skipped`] : []),
      ];
      return { model: modifyFields(model, { opened: () => Option.none() }), commands: [RefreshLibrary(), Toast({ message: parts.join(" · "), ms: 6000 }), Measure()] };
    },
    FailedLoad: ({ job, reason, error }) => {
      if (!Option.exists(model.opened, (o) => Option.exists(o.loading, (l) => l.job === job))) return { model };
      const said = reason === "stopped" ? "Stopped loading. The audio loaded so far stays."
        : reason === "full" ? "This device ran out of space. The audio loaded so far stays."
          : `Couldn’t load the audio. ${error}`;
      return {
        model: modifyFields(model, { opened: (opened) => Option.map(opened, (o) => ({ ...o, loading: Option.none() })) }),
        commands: [RefreshLibrary(), Toast({ message: said, ms: reason === "full" ? 6000 : 0 }), Measure()],
      };
    },
    // Stopping ends the Subscription, which aborts the load; the audio loaded so far stays.
    ClickedStopLoad: () => {
      if (!loading(model)) return { model };
      return {
        model: modifyFields(model, { opened: (opened) => Option.map(opened, (o) => ({ ...o, loading: Option.none() })) }),
        commands: [RefreshLibrary(), Toast({ message: "Stopped loading. The audio loaded so far stays.", ms: 0 }), Measure()],
      };
    },

    CompletedEffect: () => ({ model }),
    CompletedHoldDialog: () => ({ model }),
  });
