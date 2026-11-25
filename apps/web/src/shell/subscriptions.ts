/**
 * SUBSCRIPTIONS: what the shell hears from outside, for as long as the Model says. Practice's
 * own Subscriptions and microphone run under it, only while Practice is open.
 */
import { Schema, Stream } from "effect";
import { ManagedResource, Subscription } from "foldkit";
import type { MicService } from "@readaloud/practice/mic";
import type { Services as StudioServices } from "../studio/update";
import { audioCache } from "../lib/db";
import { startLibrarySync } from "../lib/librarySync";
import { audioNoticeMessage } from "../lib/storage";
import { startCoverSync } from "../state/covers";
import * as Linux from "../linux/subscriptions";
import * as Practice from "../practice/subscriptions";
import * as Settings from "../settings/subscriptions";
import * as Studio from "../studio/subscriptions";
import { listening } from "./listen";
import { Message, type Breakpoint, type Model } from "./model";
import { isReader } from "./routes";
import { isTyping, shortcutFor } from "./shortcuts";
import { showRail } from "./update";
import { worldChanges } from "./world";

/** Saved audio arrives in bursts while a document is prepared, so the sidebar catches up at most this often. */
const SAVED_AUDIO_EVERY_MS = 1000;

const PHONE = "(max-width: 639.98px)";
const WIDE = "(min-width: 1025px)";

/** sm: < 640px, md: 640–1024px, lg: > 1024px */
export const breakpointNow = (): Breakpoint => (window.matchMedia(PHONE).matches ? "sm" : window.matchMedia(WIDE).matches ? "lg" : "md");

const breakpoints = listening<Message>((emit) => {
  const queries = [window.matchMedia(PHONE), window.matchMedia(WIDE)];
  const changed = () => emit(Message.ChangedBreakpoint({ breakpoint: breakpointNow() }));
  for (const query of queries) query.addEventListener("change", changed);
  return () => { for (const query of queries) query.removeEventListener("change", changed); };
});

const visibility = listening<Message>((emit) => {
  const changed = () => { if (document.visibilityState === "visible") emit(Message.BecameVisible()); };
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
});

const shell = Subscription.make<Model, Message>()((entry) => ({
  world: Subscription.persistentEntry(worldChanges.pipe(Stream.map((world) => Message.ChangedWorld({ world })))),
  breakpoint: Subscription.persistentEntry(breakpoints),
  visibility: Subscription.persistentEntry(visibility),
  librarySync: Subscription.persistentEntry(listening<Message>((emit) => startLibrarySync(() => emit(Message.ChangedLibraryElsewhere())))),
  // The Library's covers stay current for the app's whole life. The covers store keeps them; nothing comes back here.
  covers: Subscription.persistentEntry(listening<Message>(() => startCoverSync())),
  // Saved audio is managed behind playback; say when that changed what is kept on this device.
  audioNotices: Subscription.persistentEntry(
    listening<Message>((emit) => audioCache.onNotice((notice) => emit(Message.HeardAudioNotice({ message: audioNoticeMessage(notice) })))),
  ),

  // Audio saved for a document shows on its row in the open sidebar.
  savedAudio: entry(
    { open: Schema.Boolean },
    {
      modelToDependencies: (model) => ({ open: showRail(model) && model.world.railOpen }),
      dependenciesToStream: ({ open }) =>
        open
          ? listening<Message>((emit) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const stop = audioCache.subscribe(() => {
              if (!timer) timer = setTimeout(() => { timer = undefined; emit(Message.ChangedSavedAudio()); }, SAVED_AUDIO_EVERY_MS);
            });
            return () => { stop(); clearTimeout(timer); };
          })
          : Stream.empty,
    },
  ),

  // The keyboard map. The listener decides at once whether a key is the app's, to keep it from the browser.
  keys: entry(
    { hasDoc: Schema.Boolean, overlayOpen: Schema.Boolean, onReader: Schema.Boolean },
    {
      modelToDependencies: (model) => ({
        hasDoc: model.world.docId !== null,
        overlayOpen: model.world.focus || model.world.shortcutsOpen || model.world.menuOpen,
        onReader: isReader(model.pathname),
      }),
      dependenciesToStream: (context) =>
        listening<Message>((emit) => {
          const onKey = (e: KeyboardEvent) => {
            const shortcut = shortcutFor({ key: e.key, typing: isTyping(e.target), modified: e.metaKey || e.ctrlKey || e.altKey }, context);
            if (!shortcut) return;
            e.preventDefault();
            emit(Message.PressedShortcut({ shortcut }));
          };
          window.addEventListener("keydown", onKey);
          return () => window.removeEventListener("keydown", onKey);
        }),
    },
  ),

  // A click on the keyboard sheet's backdrop closes it.
  shortcutsBackdrop: entry(
    { open: Schema.Boolean },
    {
      modelToDependencies: (model) => ({ open: model.world.shortcutsOpen }),
      dependenciesToStream: ({ open }) =>
        open
          ? listening<Message>((emit) => {
            const onClick = (e: MouseEvent) => { if (e.target instanceof Element && e.target.matches("[data-shortcuts-backdrop]")) emit(Message.DismissedShortcuts()); };
            document.addEventListener("click", onClick);
            return () => document.removeEventListener("click", onClick);
          })
          : Stream.empty,
    },
  ),
}));

const toPractice = (message: Parameters<typeof Message.GotPracticeMessage>[0]["message"]) => Message.GotPracticeMessage({ message });

const practice = Subscription.lift(Practice.subscriptions)<Model, Message>({ read: (model) => model.practice, toParentMessage: toPractice });

const toStudio = (message: Parameters<typeof Message.GotStudioMessage>[0]["message"]) => Message.GotStudioMessage({ message });

const studio = Subscription.lift(Studio.subscriptions)<Model, Message>({ read: (model) => model.studio, toParentMessage: toStudio });

const linux = Subscription.lift(Linux.subscriptions)<Model, Message>({ read: (model) => model.linux, toParentMessage: (message) => Message.GotLinuxMessage({ message }) });

const settings = Subscription.lift(Settings.subscriptions)<Model, Message>({ read: (model) => model.settings, toParentMessage: (message) => Message.GotSettingsMessage({ message }) });

export const subscriptions = Subscription.aggregate(shell, practice, studio, linux, settings);

/** The microphone, while Practice or Dictate holds it. Leaving the page lets it go. */
export const managedResources = ManagedResource.aggregate(
  ManagedResource.lift(Practice.managedResources)<Model, Message>({ read: (model) => model.practice, toParentMessage: toPractice }),
  ManagedResource.lift(Studio.managedResources)<Model, Message>({ read: (model) => model.studio, toParentMessage: toStudio }),
);

export type Services = MicService | StudioServices;
