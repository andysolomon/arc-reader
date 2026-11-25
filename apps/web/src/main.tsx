import { Effect } from "effect";
import { Runtime } from "foldkit";
import { reloadOnNewBuild, reloadWhenIdle } from "./lib/appUpdate";
import { isBundledApp, isNativeApp, lockZoom } from "./lib/native";
import "./lib/practiceHost";
import { shellApplication, type Flags } from "./shell/main";
import { startIslands } from "./shell/react/islands";
import { breakpointNow } from "./shell/subscriptions";
import { readWorld } from "./shell/world";
import { usePlayer } from "./state/player";
import "./styles.css";

// The service worker caches the site for the browser PWA. The iOS shell never
// registers one: on its bundled files a worker can intercept them and leave a
// blank screen, and loaded from the server the shell should show each deploy,
// not a cached copy.
if (isNativeApp()) {
  lockZoom();
  void navigator.serviceWorker?.getRegistrations().then((regs) => {
    for (const reg of regs) void reg.unregister();
  });
  if (!isBundledApp()) reloadOnNewBuild(usePlayer);
} else {
  void import("virtual:pwa-register").then(({ registerSW }) => {
    registerSW({ immediate: true, onNeedReload: () => reloadWhenIdle(usePlayer) });
  });
}

// The Foldkit shell draws the page; React, started beside it, draws the screens that are still React into the shell's slots.
Runtime.run(shellApplication(document.getElementById("root")), {
  flags: Effect.sync((): Flags => ({ breakpoint: breakpointNow(), world: readWorld(), touch: window.matchMedia("(pointer: coarse)").matches })),
});

const reactRoot = document.createElement("div");
reactRoot.id = "react-root";
document.body.appendChild(reactRoot);
startIslands(reactRoot);
