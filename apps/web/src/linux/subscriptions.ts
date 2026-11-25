/**
 * SUBSCRIPTIONS for the Linux page: the player as the surfaces show it, the Waybar module's
 * scroll wheel (which way it turned), and the clock in the bar.
 */
import { Stream } from "effect";
import { Subscription } from "foldkit";
import { LOCAL_ENGINE } from "../engine/types";
import { listening } from "../shell/listen";
import { usePlayer } from "../state/player";
import { useSettings } from "../state/settings";
import { isLocalVoice } from "../state/voices";
import { Message, type Model, type Playback } from "./model";

const NOTHING_PLAYING = "Nothing playing. Open a document in the Reader first.";

export function readPlayback(): Playback {
  const p = usePlayer.getState();
  const settings = useSettings.getState();
  const doc = p.doc;
  return {
    hasDoc: !!doc,
    current: doc ? doc.sentences[p.index]?.text ?? "" : NOTHING_PLAYING,
    previous: doc && p.index > 0 ? doc.sentences[p.index - 1]?.text ?? "" : "",
    playing: p.playing,
    elapsed: Math.round(p.elapsed / p.speed),
    speed: p.speed,
    percent: Math.round(p.fraction * 1000) / 10,
    localVoice: p.offline || isLocalVoice(p.voiceId) || settings.engine === LOCAL_ENGINE,
    highlight: settings.highlightStyle,
  };
}

export const subscriptions = Subscription.make<Model, Message>()(() => ({
  // The player changes every frame while it plays; only what the surfaces show comes through.
  linuxPlayback: Subscription.persistentEntry(listening<Message>((emit) => {
    let last = "";
    const check = () => {
      const playback = readPlayback();
      const key = JSON.stringify(playback);
      if (key === last) return;
      last = key;
      emit(Message.ChangedPlayback({ playback }));
    };
    const stops = [usePlayer.subscribe(check), useSettings.subscribe(check)];
    check();
    return () => { for (const stop of stops) stop(); };
  })),
  // Scrolling over the Waybar module changes speed, as on the desktop; the page doesn't scroll for it.
  linuxWheel: Subscription.persistentEntry(listening<Message>((emit) => {
    const onWheel = (e: WheelEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-waybar-module]")) return;
      e.preventDefault();
      emit(Message.WheeledWaybar({ faster: e.deltaY < 0 }));
    };
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => window.removeEventListener("wheel", onWheel, { capture: true });
  })),
  linuxClock: Subscription.persistentEntry(Stream.tick("30 seconds").pipe(Stream.map(() => Message.TickedClock({ now: Date.now() })))),
}));
