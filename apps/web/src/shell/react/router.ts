import { createPath, type Navigator, type To } from "react-router-dom";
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
