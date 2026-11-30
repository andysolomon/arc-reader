/**
 * SUBSCRIPTIONS for Settings → Storage: the amount chosen in the settings store, saved audio as
 * it changes (measured at most once a second) and on returning to the window, a load in progress
 * (stopping the stream aborts it), and Escape or the backdrop for an open dialog.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { Subscription } from "foldkit";
import { emitting } from "@readaloud/practice/streams";
import { hasFish, hasOpenAI } from "../../engine/providers";
import { importBackup, type ImportPlan, type OpenedBackup } from "../../lib/audioBackup";
import { audioCache } from "../../lib/db";
import { isNativeApp } from "../../lib/native";
import { listening } from "../../shell/listen";
import { useSettings } from "../../state/settings";
import { Message, type Model } from "./model";

/** Saved audio arrives in bursts while a reading is prepared. */
const MEASURE_EVERY_MS = 1000;

export const subscriptions = Subscription.make<Model, Message>()((entry) => ({
  storageStores: Subscription.persistentEntry(listening<Message>((emit) => {
    let last = "";
    const check = () => {
      const stores = { choice: useSettings.getState().audioLimit, paid: hasOpenAI() || hasFish(), native: isNativeApp() };
      const key = JSON.stringify(stores);
      if (key === last) return;
      last = key;
      emit(Message.ChangedStores(stores));
    };
    const stop = useSettings.subscribe(check);
    check();
    return stop;
  })),

  storageChanges: Subscription.persistentEntry(listening<Message>((emit) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = audioCache.subscribe(() => {
      if (!timer) timer = setTimeout(() => { timer = undefined; emit(Message.ChangedSavedAudio()); }, MEASURE_EVERY_MS);
    });
    const onFocus = () => emit(Message.ChangedSavedAudio());
    window.addEventListener("focus", onFocus);
    return () => { stop(); clearTimeout(timer); window.removeEventListener("focus", onFocus); };
  })),

  storageLoad: entry(
    { load: Schema.Option(Schema.Struct({ job: Schema.Number, backup: Schema.Unknown, plan: Schema.Unknown, documents: Schema.Boolean })) },
    {
      modelToDependencies: (model) => ({
        load: Option.flatMap(model.opened, (o) => Option.map(o.loading, (l) => ({ job: l.job, backup: o.backup, plan: o.plan, documents: o.addDocuments }))),
      }),
      dependenciesToStream: ({ load }) =>
        Option.match(load, {
          onNone: () => Stream.empty,
          onSome: ({ job, backup, plan, documents }) =>
            emitting<Message, never>((emit) =>
              Effect.tryPromise({
                try: (signal) => importBackup(backup as OpenedBackup, plan as ImportPlan, { documents, signal, onProgress: (done, total) => emit(Message.ProgressedLoad({ job, done, total })) }),
                catch: (error) => error,
              }).pipe(Effect.match({
                onSuccess: (done) => emit(Message.FinishedLoad({ job, clips: done.clips, bytes: done.bytes, documents: done.documents, damaged: done.damaged })),
                onFailure: (error) => {
                  const name = (error as Error)?.name;
                  // A stopped load ends this stream before it can say so; anything else is reported.
                  if (name === "AbortError") return;
                  emit(Message.FailedLoad({ job, reason: name === "QuotaExceededError" ? "full" : "other", error: (error as Error)?.message ?? "" }));
                },
              }))),
        }),
    },
  ),

  storageDialog: entry(
    { open: Schema.Boolean },
    {
      modelToDependencies: (model) => ({ open: model.dialog._tag !== "Closed" || Option.isSome(model.opened) }),
      dependenciesToStream: ({ open }) =>
        open
          ? listening<Message>((emit) => {
            const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); emit(Message.DismissedDialog()); } };
            const onClick = (e: MouseEvent) => { if (e.target instanceof Element && e.target.matches("[data-storage-backdrop]")) emit(Message.DismissedDialog()); };
            document.addEventListener("keydown", onKey, true);
            document.addEventListener("click", onClick);
            return () => { document.removeEventListener("keydown", onKey, true); document.removeEventListener("click", onClick); };
          })
          : Stream.empty,
    },
  ),
}));
