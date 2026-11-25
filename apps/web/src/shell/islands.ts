/**
 * The places in the Foldkit shell where React still draws: the screens that have not moved yet,
 * the sidebar's list of documents, the player, and pull to reload. The shell's view leaves each
 * one empty and marks it with the `Island` Mount; the Mount puts its element here for as long as
 * it is on the page, and one React root (react/islands.tsx) draws into each through a portal.
 */

export type Slot = "page" | "sidebar" | "player" | "pull" | "settings-storage" | "settings-usage";

export type Slots = Readonly<Partial<Record<Slot, HTMLElement>>>;

let slots: Slots = {};
const listeners = new Set<() => void>();

export const snapshot = (): Slots => slots;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Lend `element` to React as `slot`, until the returned function takes it back. */
export function lend(slot: Slot, element: HTMLElement): () => void {
  slots = { ...slots, [slot]: element };
  for (const listener of listeners) listener();
  return () => {
    if (slots[slot] !== element) return;
    const { [slot]: _gone, ...rest } = slots;
    slots = rest;
    for (const listener of listeners) listener();
  };
}
