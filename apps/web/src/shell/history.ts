/**
 * The app's one browser history. The Foldkit shell and the React screens it still hosts both
 * move through here, so each sees every move the other makes:
 *
 * - React Router reads `snapshot()` and moves with `navigate` (react/router.tsx).
 * - Foldkit hears each move as its `foldkit:urlchange` event, and a Back or Forward as
 *   `popstate`, and moves with the `NavigateTo` Command, which calls `navigate`.
 *
 * Entries carry React Router's own state shape ({ usr, key, idx }), so a location's key and the
 * state passed with it survive a reload as they did under BrowserRouter.
 */

export type Action = "POP" | "PUSH" | "REPLACE";

export interface Place {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly state: unknown;
  readonly key: string;
}

export interface Snapshot {
  readonly location: Place;
  /** How the current entry was reached. A first load counts as POP, as in React Router. */
  readonly action: Action;
}

interface Entry { usr?: unknown; key?: string; idx?: number }

const entry = (): Entry => (window.history.state ?? {}) as Entry;

const read = (): Place => {
  const { usr = null, key = "default" } = entry();
  return { pathname: window.location.pathname, search: window.location.search, hash: window.location.hash, state: usr, key };
};

const newKey = () => Math.random().toString(36).slice(2, 10);

const listeners = new Set<() => void>();
let current: Snapshot | null = null;

const settle = (action: Action) => {
  current = { location: read(), action };
  for (const listener of listeners) listener();
};

/** Started on first use, so Node can import this module without a window. */
function start(): Snapshot {
  if (current) return current;
  if (entry().idx == null) window.history.replaceState({ ...entry(), idx: 0 }, "");
  window.addEventListener("popstate", () => settle("POP"));
  current = { location: read(), action: "POP" };
  return current;
}

export const snapshot = (): Snapshot => start();

export function subscribe(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Open `to` in the app: a new entry, or in place of this one with `replace`. A number steps
 * through history instead (-1 is Back), and the browser reports where it landed as a popstate.
 */
export function navigate(to: string | number, { replace = false, state = null }: { replace?: boolean; state?: unknown } = {}): void {
  start();
  if (typeof to === "number") {
    window.history.go(to);
    return;
  }
  const idx = (entry().idx ?? 0) + (replace ? 0 : 1);
  const next: Entry = { usr: state, key: newKey(), idx };
  if (replace) window.history.replaceState(next, "", to);
  else window.history.pushState(next, "", to);
  settle(replace ? "REPLACE" : "PUSH");
  window.dispatchEvent(new CustomEvent("foldkit:urlchange"));
}
