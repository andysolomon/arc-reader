/**
 * The app's keyboard map, as the React shell had it: ignored while typing, except Esc (⌘↵ is
 * Compose's own). Pure, so the keydown listener can decide at once whether a key is the app's
 * (and keep it from the browser) while `update` decides what it does.
 */
import type { Shortcut } from "./model";

/** The Library listens for this to put the cursor in its search. */
export const FOCUS_SEARCH_EVENT = "readaloud:focus-search";

export interface KeyPress {
  readonly key: string;
  readonly typing: boolean;
  readonly modified: boolean;
}

export interface KeyContext {
  /** A document is loaded in the player. */
  readonly hasDoc: boolean;
  /** Focus mode, the keyboard sheet or the player's menu is open. */
  readonly overlayOpen: boolean;
  readonly onReader: boolean;
}

export function shortcutFor({ key, typing, modified }: KeyPress, { hasDoc, overlayOpen, onReader }: KeyContext): Shortcut | null {
  if (key === "Escape") return overlayOpen ? "CloseOverlays" : null;
  if (typing || modified) return null;
  if (key === "?") return "ToggleShortcuts";
  if (key === "/") return "SearchLibrary";
  if (!hasDoc) return null;
  switch (key) {
    case " ": return "TogglePlayback";
    case "ArrowLeft": return "Previous";
    case "ArrowRight": return "Next";
    case "[": return "Slower";
    case "]": return "Faster";
    case "f":
    case "F": return onReader ? "ToggleFocus" : null;
    default: return null;
  }
}

/** A text field, a select, or something editable: keys there are the user's typing. */
export function isTyping(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}
