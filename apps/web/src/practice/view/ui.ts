/**
 * The shared React components the Practice screen used (packages/ui: Button, Popover, Dialog,
 * Input, SectionLabel), rebuilt as pure view functions with the same classes (the ones every
 * Foldkit screen shares are in src/view/kit.ts),
 * so the screen keeps its look. What those components did in effects (focus, placement) is a
 * Mount here; closing on Escape or a press outside is a Subscription (subscriptions.ts).
 */
import { Effect, Schema } from "effect";
import { Mount } from "foldkit";
import type { Attribute, ChildAttribute, Html, HtmlBuilder } from "foldkit/html";
import type { IconNode } from "lucide";
import { cn, holdFocus, icon } from "../../view/kit";
import { Message } from "../model";

export { button, cn, icon, iconButton, when, type ButtonOptions, type Children } from "../../view/kit";

export type H = HtmlBuilder<Message>;
export type Attr = Attribute<Message> | ChildAttribute;

/** packages/ui's SectionLabel. */
export const sectionLabel = (h: H, text: string, attrs: ReadonlyArray<Attr> = []): Html =>
  h.div([h.Class("text-[12px] uppercase tracking-[.08em] text-fg2"), ...attrs], [text]);

/** packages/ui's Input, without a leading icon. */
export const input = (h: H, className: string, attrs: ReadonlyArray<Attr>): Html =>
  h.input([h.Class(cn("h-10 rounded-control border border-line bg-bg2 px-3.5 text-fg transition-colors focus:border-fg3 focus-visible:outline-offset-0", className)), ...attrs]);

/** The arrow box in the trailing slot of the big primary buttons. */
export const arrowBox = (h: H, arrow: IconNode): Html =>
  h.span([h.AriaHidden(true), h.Class("grid size-8 place-items-center rounded-control bg-black/15")], [icon(h, arrow, 18)]);

/**
 * Hang a popover just under its anchor (a marked word, a banked word's row), as the React
 * screen measured it, and keep the anchor on screen. Runs once per popover: each word's
 * popover is keyed by its anchor, so another word mounts a new one.
 */
export const PlaceUnder = Mount.define("PlaceUnder", {
  args: { anchorId: Schema.String },
  messages: [Message.CompletedPlace],
  execute: ({ element, anchorId }) =>
    Effect.sync(() => {
      const anchor = document.getElementById(anchorId);
      if (anchor instanceof HTMLElement && element instanceof HTMLElement) {
        element.style.top = `${anchor.offsetTop + anchor.offsetHeight + 6}px`;
        if (anchor.tagName === "BUTTON" && anchor.closest("[data-dismiss-plain]")) anchor.scrollIntoView({ block: "nearest" });
      }
      return Message.CompletedPlace();
    }),
});

/** The level menu puts the focus on the level that is chosen. */
export const FocusChecked = Mount.define("FocusChecked", {
  messages: [Message.CompletedFocus],
  execute: ({ element }) =>
    Effect.sync(() => {
      element.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
      return Message.CompletedFocus();
    }),
});

/** packages/ui's Dialog: the focus goes to its first control, Tab stays inside, and the focus goes back on close. */
export const HoldDialog = Mount.define("HoldDialog", {
  messages: [Message.CompletedHoldDialog],
  execute: ({ element }) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(Effect.sync(() => holdFocus(element)), (restore) => Effect.sync(restore));
      return Message.CompletedHoldDialog();
    }),
});
