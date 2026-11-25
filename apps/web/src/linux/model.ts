/**
 * MODEL and MESSAGES for the Linux page: mock-ups of the Omarchy surfaces (Waybar, a mako
 * notification, a mini-window), live with whatever the player has open. A child program of the
 * Foldkit shell. Schemas only.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";

/** What the surfaces show from the player and Settings, rounded to what they display. */
export const Playback = Schema.Struct({
  hasDoc: Schema.Boolean,
  current: Schema.String,
  previous: Schema.String,
  playing: Schema.Boolean,
  /** Seconds heard so far, at the speed playing. */
  elapsed: Schema.Number,
  speed: Schema.Number,
  /** How far through the document, 0 to 100, to a tenth. */
  percent: Schema.Number,
  /** Reading with the browser's own voice: the speech server is out of reach, or chosen away. */
  localVoice: Schema.Boolean,
  highlight: Schema.String,
});
export type Playback = typeof Playback.Type;

export const Model = Schema.Struct({ playback: Playback, now: Schema.Number });
export type Model = typeof Model.Type;

export const PlayerAction = Schema.Literals(["toggle", "stop", "prev", "next", "faster", "slower"]);

export const Message = defineMessageUnion({
  // The user
  ClickedPlayer: { action: PlayerAction },
  WheeledWaybar: { faster: Schema.Boolean },

  // Subscriptions
  ChangedPlayback: { playback: Playback },
  TickedClock: { now: Schema.Number },

  // Commands
  CompletedPlayerAction: {},
});
export type Message = typeof Message.Type;
