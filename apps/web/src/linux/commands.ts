import { Effect } from "effect";
import { Command } from "foldkit";
import { usePlayer } from "../state/player";
import { Message, PlayerAction } from "./model";

/** What each control asks of the player. */
export const RunPlayer = Command.define("RunLinuxPlayer", {
  args: { action: PlayerAction },
  messages: [Message.CompletedPlayerAction],
  execute: ({ action }) => Effect.sync(() => {
    const player = usePlayer.getState();
    if (action === "toggle") player.toggle();
    else if (action === "stop") player.stop();
    else if (action === "prev") player.prev();
    else if (action === "next") player.next();
    else player.nudgeSpeed(action === "faster" ? 0.25 : -0.25);
    return Message.CompletedPlayerAction();
  }),
});
