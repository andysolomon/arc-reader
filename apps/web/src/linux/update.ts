import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { RunPlayer } from "./commands";
import { Message, type Model, type Playback } from "./model";

type Return = Update.Return<Model, Message>;

const NOTHING: Playback = { hasDoc: false, current: "", previous: "", playing: false, elapsed: 0, speed: 1, percent: 0, localVoice: false, highlight: "block" };

/** The page starts empty; its Subscriptions bring the player and the clock in at once. */
export const init = (): Model => ({ playback: NOTHING, now: 0 });

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ClickedPlayer: ({ action }) => ({ model, commands: [RunPlayer({ action })] }),
    WheeledWaybar: ({ faster }) => ({ model, commands: [RunPlayer({ action: faster ? "faster" : "slower" })] }),
    ChangedPlayback: ({ playback }) => ({ model: modifyFields(model, { playback: () => playback }) }),
    TickedClock: ({ now }) => ({ model: modifyFields(model, { now: () => now }) }),
    CompletedPlayerAction: () => ({ model }),
  });
