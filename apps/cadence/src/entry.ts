/**
 * Browser entry: boot the Foldkit Runtime. Everything else imports and tests without a DOM.
 * What the app needs to know before its first screen (the stored progress, the day, the kind
 * of pointer) is read here once and handed to `init` as Flags.
 */
import "@fontsource-variable/inter";
import "./styles.css";
import { Effect } from "effect";
import { Runtime } from "foldkit";
import { dayOf } from "@readaloud/practice/score";
import { PROGRESS_KEY } from "./commands";
import { configureHost } from "./host";
import { Flags, Model, init, managedResources, subscriptions, update, view } from "./main";

configureHost(new URL("api", document.baseURI).pathname.replace(/\/$/, ""));

const stored = (): unknown => {
  try { return JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null"); } catch { return null; }
};

const flags = Effect.sync((): Flags => ({
  stored: stored(),
  today: dayOf(Date.now()),
  coarsePointer: typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches,
}));

Runtime.run(
  Runtime.makeApplication({ Model, Flags, init, update, view, subscriptions, managedResources, container: document.getElementById("root") }),
  { flags },
);
