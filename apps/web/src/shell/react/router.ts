import { createPath, type NavigateFunction, type Navigator, type To } from "react-router-dom";
import { navigate } from "../history";

const hrefOf = (to: To) => (typeof to === "string" ? to : createPath(to));

/**
 * React Router's way into the app's one history (../history.ts): every Link and `navigate` in
 * the React screens moves through it, so the Foldkit shell hears each move.
 */
export const navigator: Navigator = {
  createHref: hrefOf,
  go: (delta) => navigate(delta),
  push: (to, state) => navigate(hrefOf(to), { state }),
  replace: (to, state) => navigate(hrefOf(to), { replace: true, state }),
};

/** React Router\'s `navigate`, for the library code that takes one (lib/openDoc.ts) when the shell calls it. */
export const navigateFunction = ((to: To | number, options?: { replace?: boolean; state?: unknown }) =>
  typeof to === "number" ? navigate(to) : navigate(hrefOf(to), { replace: options?.replace, state: options?.state })) as NavigateFunction;
