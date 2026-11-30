/**
 * The shell's copy of the React app's stores: `readWorld` takes it, `worldChanges` streams
 * each new one. The stores are still where the React screens read and write, so they stay the
 * truth until those screens move too.
 */
import type { Stream } from "effect";
import { getTheme, systemTheme } from "@readaloud/tokens";
import { hasSpeechApi, usesBuiltInProxy } from "../engine/providers";
import { LOCAL_ENGINE } from "../engine/types";
import { useLibrary } from "../state/library";
import { usePlayer } from "../state/player";
import { useSettings } from "../state/settings";
import { useToast } from "../state/toast";
import { getVoice, useVoices } from "../state/voices";
import { listening } from "./listen";
import type { World } from "./model";

export function readWorld(): World {
  const settings = useSettings.getState();
  const player = usePlayer.getState();
  const toast = useToast.getState();
  const theme = getTheme(settings.theme ?? systemTheme());
  return {
    theme: theme.id,
    themeName: theme.name,
    scheme: theme.scheme,
    background: theme.colors.bg,
    railOpen: settings.railOpen,
    email: settings.email,
    localVoice: settings.engine === LOCAL_ENGINE,
    builtInProxy: usesBuiltInProxy(),
    speechApi: hasSpeechApi(),
    audioLimit: settings.audioLimit,
    libraryCount: useLibrary.getState().items.length,
    docId: player.doc?.id ?? null,
    playing: player.playing,
    speed: player.speed,
    voiceName: getVoice(player.voiceId).name,
    focus: player.focus,
    menuOpen: player.menuOpen,
    shortcutsOpen: player.shortcutsOpen,
    offline: player.offline,
    preparing: player.preparing,
    preparationError: player.preparationError,
    speechError: player.speechError,
    reconnecting: player.reconnecting,
    toast: toast.message ? { message: toast.message, href: toast.href } : null,
  };
}

const sameWorld = (a: World, b: World) =>
  (Object.keys(a) as Array<keyof World>).every((key) =>
    key === "toast" ? a.toast?.message === b.toast?.message && a.toast?.href === b.toast?.href : a[key] === b[key]);

/** Each change to what the shell shows. The player's store changes on every word read, so only real changes come through. */
export const worldChanges: Stream.Stream<World> = listening<World>((emit) => {
  let last: World | null = null;
  const check = () => {
    const next = readWorld();
    if (last && sameWorld(last, next)) return;
    last = next;
    emit(next);
  };
  const stops = [useSettings.subscribe(check), usePlayer.subscribe(check), useToast.subscribe(check), useLibrary.subscribe(check), useVoices.subscribe(check)];
  // Starts with the stores as they are now, which may have moved since the shell started.
  check();
  return () => { for (const stop of stops) stop(); };
});
