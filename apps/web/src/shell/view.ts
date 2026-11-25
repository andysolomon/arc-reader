/**
 * VIEW: the frame around every screen, a pure function of the Model. Markup and classes are the
 * React shell's (Shell, Rail, TabBar, the banners, Toast and the keyboard sheet before the move),
 * so it looks the same. Where React still draws, the view leaves an empty element marked with
 * the `Island` Mount (islands.ts).
 */
import { Effect, Option, Schema } from "effect";
import { Mount } from "foldkit";
import type { Document, Html, HtmlBuilder } from "foldkit/html";
import { AudioLines, BookOpenCheck, Library, Link2, Mic, Moon, PanelLeft, SlidersHorizontal, SquarePen, Sun, WifiOff, X, type IconNode } from "lucide";
import { SHORTCUTS } from "../data/shortcuts";
import { view as authView } from "../auth/view";
import { view as linuxView } from "../linux/view";
import { view as practiceView } from "../practice/view/practice";
import { view as settingsView } from "../settings/view";
import { view as studioView } from "../studio/view";
import { cn, holdFocus, icon, iconButton } from "../view/kit";
import { lend, type Slot } from "./islands";
import { Message, type Model, type PlayerAction } from "./model";
import { COMPOSE, LIBRARY, RAIL_WIDTH, SCREENS, isAuth, isCurrent, isLinux, isPractice, isSettings, isShare, isStudio, type IconName, type Screen } from "./routes";
import { showRail, showTabs, toastOffset } from "./update";

type H = HtmlBuilder<Message>;

// Mounts ---------------------------------------------------------------------------------------

/** Lend this element to React for as long as it is on the page. */
export const Island = Mount.define("Island", {
  args: { slot: Schema.Literals(["page", "sidebar", "player", "pull"]) },
  messages: [Message.MountedIsland],
  execute: ({ element, slot }) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(Effect.sync(() => lend(slot, element as HTMLElement)), (giveBack) => Effect.sync(giveBack));
      return Message.MountedIsland();
    }),
});

/** The keyboard sheet holds the focus while it is open, and gives it back on close. */
export const HoldShortcuts = Mount.define("HoldShortcuts", {
  messages: [Message.CompletedHoldShortcuts],
  execute: ({ element }) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(Effect.sync(() => holdFocus(element)), (restore) => Effect.sync(restore));
      return Message.CompletedHoldShortcuts();
    }),
});

/** An element React draws into. It takes no room of its own: what React draws is laid out as the frame's child. */
const island = (h: H, slot: Exclude<Slot, "settings-storage" | "settings-usage">, attributes: Parameters<H["div"]>[0] = []): Html =>
  h.keyed("div")(`island-${slot}`, [h.Class("contents"), ...attributes, h.OnMount(Island({ slot }))], []);

// Icons ----------------------------------------------------------------------------------------

const ICONS: Record<IconName, IconNode> = {
  compose: SquarePen, library: Library, voices: Mic, studio: AudioLines, practice: BookOpenCheck, settings: SlidersHorizontal,
};

// The sidebar ----------------------------------------------------------------------------------

const ICON = "grid size-9 shrink-0 place-items-center rounded-control border-0 transition-colors duration-fast";
const IDLE = "bg-transparent text-fg2 hover:bg-bg3 hover:text-fg";

const railLink = (model: Model, h: H, screen: Screen): Html => {
  const active = isCurrent(screen, model.pathname, false);
  return h.keyed("a")(screen.to, [
    h.Href(screen === COMPOSE ? "/" : screen.to), h.Title(screen.label), h.AriaLabel(screen.label),
    ...(active ? [h.AriaCurrent("page")] : []),
    h.Class(cn(ICON, active ? "bg-bg3 text-fg" : IDLE)),
  ], [icon(h, ICONS[screen.icon], 20, { strokeWidth: 1.5 })]);
};

const themeButton = (model: Model, h: H): Html => {
  const label = `Switch theme (current: ${model.world.themeName})`;
  return h.keyed("button")("theme", [h.Type("button"), h.OnClick(Message.ClickedCycleTheme()), h.Title(label), h.AriaLabel(label), h.Class(cn(ICON, IDLE))], [
    icon(h, model.world.scheme === "light" ? Sun : Moon, 20, { strokeWidth: 1.5, className: "block" }),
  ]);
};

const accountButton = (model: Model, h: H): Html => {
  const { email } = model.world;
  return h.keyed("button")("account", [
    h.Type("button"), h.OnClick(Message.ClickedAccount()), h.Title(email ?? "Sign in"), h.AriaLabel(email ? `Account: ${email}` : "Sign in"), h.Class(cn(ICON, IDLE)),
  ], [h.span([h.Class(cn("size-6 rounded-full", email ? "bg-accent" : "border border-dashed border-fg3")), h.AriaHidden(true)], [])]);
};

const collapseButton = (model: Model, h: H): Html => {
  const open = model.world.railOpen;
  const label = open ? "Collapse sidebar" : "Expand sidebar";
  return h.keyed("button")("collapse", [
    h.Type("button"), h.OnClick(Message.ClickedToggleRail()), h.Title(label), h.AriaLabel(label), h.AriaExpanded(open),
    h.Class(cn(ICON, "bg-transparent text-fg3 hover:bg-bg3 hover:text-fg")),
  ], [icon(h, PanelLeft, 20, { strokeWidth: 1.5 })]);
};

const mark = (h: H): Html =>
  h.span([h.Class("grid size-7 shrink-0 place-items-center rounded-control bg-accent font-serif text-[15px] font-semibold text-accent-fg"), h.AriaHidden(true)], ["R"]);

const spacer = (h: H, key: string): Html => h.keyed("span")(key, [h.Class("flex-1")], []);

/** Sidebar for screens from 640px. Open, it is the library; closed, a column of icons. */
const rail = (model: Model, h: H): Html => {
  const open = model.world.railOpen;
  const onLibrary = model.pathname === LIBRARY.to || model.pathname.startsWith(`${LIBRARY.to}/`);
  return h.keyed("nav")("rail", [
    h.AriaLabel("Primary"),
    h.Class("flex shrink-0 flex-col overflow-hidden border-r border-line bg-bg transition-[width] duration-base ease-out"),
    h.Style({ width: `${open ? RAIL_WIDTH : 64}px` }),
    h.DataAttribute("open", String(open)),
  ], open
    ? [
      h.keyed("div")("head", [h.Class("flex h-16 shrink-0 items-center gap-2.5 pl-[18px] pr-3")], [
        mark(h),
        h.span([h.Class("min-w-0 flex-1 truncate whitespace-nowrap font-serif text-[17px] font-medium")], ["ReadAloud"]),
        railLink(model, h, COMPOSE),
      ]),
      h.keyed("a")("library", [
        h.Href(LIBRARY.to), ...(onLibrary ? [h.AriaCurrent("page")] : []),
        h.Class(cn("mx-2 mb-2 flex h-9 shrink-0 items-center gap-2.5 rounded-control px-2.5 text-[14px] no-underline transition-colors duration-fast", onLibrary ? "bg-bg3 text-fg" : IDLE)),
      ], [
        icon(h, Library, 18, { strokeWidth: 1.5 }),
        h.span([h.Class("flex-1")], ["Library"]),
        h.span([h.AriaHidden(true), h.Class("text-[12px] tabular-nums")], [model.world.libraryCount ? String(model.world.libraryCount) : ""]),
      ]),
      island(h, "sidebar"),
      h.keyed("div")("foot", [h.Class("flex shrink-0 items-center gap-0.5 border-t border-line p-2")], [
        ...SCREENS.map((screen) => railLink(model, h, screen)),
        spacer(h, "gap"),
        themeButton(model, h),
        accountButton(model, h),
        collapseButton(model, h),
      ]),
    ]
    : [
      h.keyed("div")("icons", [h.Class("flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-3")], [
        h.keyed("div")("mark", [h.Class("mb-3 grid h-10 place-items-center")], [mark(h)]),
        railLink(model, h, COMPOSE),
        railLink(model, h, LIBRARY),
        ...SCREENS.map((screen) => railLink(model, h, screen)),
        spacer(h, "gap"),
        themeButton(model, h),
        accountButton(model, h),
        collapseButton(model, h),
      ]),
    ]);
};

// The phone's bar of screens -------------------------------------------------------------------

const SURFACE = "border border-line bg-bg2 shadow-[0_6px_20px_-12px_rgba(0,0,0,.6)]";

/**
 * Bottom bar for < 640px: the Library and the other screens as icons in one capsule, with
 * Compose on its own beside it, the one thing here that makes something new.
 */
const tabBar = (model: Model, h: H): Html => {
  const composing = model.pathname === COMPOSE.to;
  return h.keyed("nav")("tabs", [h.AriaLabel("Primary"), h.Class("flex shrink-0 items-center gap-3 bg-bg px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2")], [
    h.div([h.Class(cn("flex h-14 min-w-0 flex-1 items-center justify-between rounded-full px-1.5", SURFACE))],
      [LIBRARY, ...SCREENS].map((screen) => {
        const active = isCurrent(screen, model.pathname, true);
        return h.keyed("a")(screen.to, [
          h.Href(screen.to), h.AriaLabel(screen.label), ...(active ? [h.AriaCurrent("page")] : []),
          h.Class(cn("grid h-11 min-w-11 flex-1 place-items-center rounded-full transition-colors duration-fast", active ? "bg-bg3 text-accent" : "text-fg2 active:bg-bg3")),
        ], [icon(h, ICONS[screen.icon], 22, { strokeWidth: active ? 2 : 1.5 })]);
      })),
    h.a([
      h.Href(COMPOSE.to), h.AriaLabel(COMPOSE.label), ...(composing ? [h.AriaCurrent("page")] : []),
      h.Class(cn("grid size-14 shrink-0 place-items-center rounded-full transition-colors duration-fast active:bg-bg3", SURFACE, composing ? "text-accent" : "text-fg")),
    ], [icon(h, SquarePen, 22, { strokeWidth: 1.5 })]),
  ]);
};

// Banners --------------------------------------------------------------------------------------

const BANNER = "flex shrink-0 flex-wrap items-center gap-3 border-b border-line bg-bg2 px-5 py-3 text-sm";

const bannerButton = (h: H, label: string, message: Message): Html =>
  h.button([h.Class("text-accent underline"), h.OnClick(message)], [label]);

const act = (action: PlayerAction) => Message.ClickedPlayerAction({ action });

/** Shown when the speech server is unreachable (or not set up) and the browser's voice reads instead. */
const offlineBanner = (model: Model, h: H): Html =>
  h.keyed("div")("offline", [h.Role("status"), h.DataAttribute("testid", "offline-banner"), h.Class("flex items-center gap-2.5 border-b border-line bg-bg2 px-4 py-2 text-[13px] text-fg2 animate-fadein")], [
    icon(h, WifiOff, 16, { strokeWidth: 1.5, className: "shrink-0 text-danger" }),
    h.span([h.Class("min-w-0 flex-1")], [
      model.world.speechApi
        ? "Speech server unreachable — reading with the browser voice. Cached sentences still play."
        : "No speech server configured — reading with the browser voice.",
    ]),
    iconButton(h, { label: "Dismiss", size: 32, onClick: act("clearOffline") }, [icon(h, X, 16, { strokeWidth: 1.5 })]),
  ]);

const preparationBanner = (model: Model, h: H): Html => {
  const { preparing, preparationError } = model.world;
  return h.keyed("div")("preparation", [h.Role(preparationError ? "alert" : "status"), h.Class(BANNER)], [
    h.span([h.Class("flex-1")], [preparing || preparationError || ""]),
    ...(preparationError ? [bannerButton(h, "Retry", Message.ClickedRetryPreparation())] : []),
    bannerButton(h, preparing ? "Cancel" : "Dismiss", act("cancelPreparation")),
  ]);
};

const speechBanner = (model: Model, h: H): Html =>
  h.keyed("div")("speech", [h.Role("alert"), h.DataAttribute("testid", "speech-error"), h.Class(BANNER)], [
    h.span([h.Class("flex-1")], [`${model.world.speechError} ${model.world.reconnecting ? "Playback resumes when the connection is back." : "Playback is paused."}`]),
    bannerButton(h, "Retry", act("retrySpeech")),
    bannerButton(h, "Use browser voice", act("useBrowserVoice")),
    bannerButton(h, "Dismiss", act("dismissSpeechError")),
  ]);

// Overlays -------------------------------------------------------------------------------------

/** One polite live region: "Playing/Paused — {voice}, {speed}×". */
const liveRegion = (model: Model, h: H): Html => {
  const { docId, playing, voiceName, speed } = model.world;
  return h.keyed("div")("live", [h.AriaLive("polite"), h.AriaAtomic(true), h.Class("sr-only-live")], [
    docId ? `${playing ? "Playing" : "Paused"} — ${voiceName}, ${Number(speed.toFixed(2))}×` : "",
  ]);
};

const TOAST = "whitespace-nowrap rounded-[10px] bg-fg px-4 py-2.5 text-[13px] text-bg shadow-overlay animate-rise";

/** Inverted toast (fg on bg) at the bottom centre, above the player. Keyed by what it says, so each new one rises in. */
const toast = (model: Model, h: H): Html => {
  const shown = model.world.toast;
  return h.keyed("div")("toast", [h.Role("status"), h.AriaLive("polite"), h.Class("pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"), h.Style({ bottom: `${toastOffset(model)}px` })],
    shown === null ? [] : shown.href
      ? [h.keyed("a")(`link:${shown.href}`, [
        h.Href(shown.href), h.Target("_blank"), h.Rel("noreferrer noopener"), h.Title(shown.href),
        h.Class(cn(TOAST, "pointer-events-auto flex min-w-0 max-w-[560px] items-center gap-2 no-underline hover:underline")),
      ], [
        icon(h, Link2, 15, { strokeWidth: 1.5, className: "shrink-0" }),
        h.span([h.Class("sr-only")], ["Link: "]),
        h.span([h.Class("truncate")], [shown.message]),
      ])]
      : [h.keyed("div")(`text:${shown.message}`, [h.Class(TOAST)], [shown.message])]);
};

/** The keyboard sheet. Esc, a click on its backdrop, or ? again closes it. */
const shortcutsDialog = (h: H): Html =>
  h.keyed("div")("shortcuts", [h.Class("fixed inset-0 z-40 grid place-items-center bg-black/40 animate-fadein"), h.DataAttribute("shortcuts-backdrop", ""), h.OnMount(HoldShortcuts())], [
    h.div([
      h.Role("dialog"), h.AriaModal(true), h.AriaLabel("Keyboard shortcuts"), h.Tabindex(-1),
      h.Class("flex w-[min(520px,calc(100%-48px))] flex-col gap-4 rounded-card border border-line bg-bg2 p-6 shadow-overlay animate-rise outline-none"),
    ], [
      h.div([h.Class("flex items-center justify-between")], [
        h.div([h.Class("font-serif text-[20px]")], ["Keyboard shortcuts"]),
        h.span([h.Class("text-[12px] text-fg2")], ["Esc to close"]),
      ]),
      h.div([h.Class("grid grid-cols-1 gap-x-7 gap-y-0.5 sm:grid-cols-2")], SHORTCUTS.map(([what, key]) =>
        h.keyed("div")(what, [h.Class("flex items-center justify-between border-b border-line py-2")], [
          h.span([h.Class("text-[13px] text-fg2")], [what]),
          h.kbd([h.Class("rounded-[6px] border border-line bg-bg3 px-[7px] py-[3px] font-mono text-[12px] tabular-nums")], [key]),
        ]))),
    ]),
  ]);

// The page -------------------------------------------------------------------------------------

const PLACEHOLDER_LINE = "block h-[1.2em] animate-pulse rounded-[6px] bg-bg3 motion-reduce:animate-none";

/** What the share sheet sent, while it is fetched and kept: two lines standing in for the text. */
const sharing = (h: H): Html =>
  h.keyed("section")("share", [h.Class("flex flex-1 flex-col px-6 pt-12"), h.AriaBusy(true), h.AriaLabel("Opening shared content")], [
    h.div([h.Class("mx-auto flex w-full max-w-measure flex-col gap-3 font-serif text-[19px]")], [
      h.span([h.Class(`${PLACEHOLDER_LINE} w-full`)], []),
      h.span([h.Class(`${PLACEHOLDER_LINE} w-[80%]`)], []),
    ]),
  ]);

/** The screen itself: Practice, sign-in, the share page, Studio, Settings and the Linux page are drawn here; every other screen is still React's. */
const page = (model: Model, h: H): Html => {
  if (isShare(model.pathname)) return sharing(h);
  if (isSettings(model.pathname) && Option.isSome(model.settings)) {
    return h.keyed("div")("settings", [h.Class("contents")], [
      h.submodel({ slotId: "settings", model: model.settings.value, view: settingsView, toParentMessage: (message) => Message.GotSettingsMessage({ message }) }),
    ]);
  }
  if (isLinux(model.pathname) && Option.isSome(model.linux)) {
    return h.keyed("div")("linux", [h.Class("contents")], [
      h.submodel({ slotId: "linux", model: model.linux.value, view: linuxView, toParentMessage: (message) => Message.GotLinuxMessage({ message }) }),
    ]);
  }
  if (isStudio(model.pathname) && Option.isSome(model.studio)) {
    return h.keyed("div")("studio", [h.Class("contents")], [
      h.submodel({ slotId: "studio", model: model.studio.value, view: studioView, viewInputs: { pathname: model.pathname }, toParentMessage: (message) => Message.GotStudioMessage({ message }) }),
    ]);
  }
  if (isAuth(model.pathname) && Option.isSome(model.auth)) {
    return h.keyed("div")("auth", [h.Class("contents")], [
      h.submodel({ slotId: "auth", model: model.auth.value, view: authView, toParentMessage: (message) => Message.GotAuthMessage({ message }) }),
    ]);
  }
  return isPractice(model.pathname)
    ? Option.match(model.practice, {
      // Its saved progress is read first, which takes no time worth showing.
      onNone: () => h.keyed("div")("practice-loading", [h.Class("min-h-0 flex-1")], []),
      onSome: (practice) => h.keyed("div")("practice", [h.Class("contents")], [
        h.submodel({ slotId: "practice", model: practice, view: practiceView, toParentMessage: (message) => Message.GotPracticeMessage({ message }) }),
      ]),
    })
    : island(h, "page");
};

const frame = (model: Model, h: H): Html => {
  const { world } = model;
  return h.div([h.Class("flex h-full flex-col overflow-hidden bg-bg pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] text-fg")], [
    liveRegion(model, h),
    h.keyed("div")("body", [h.Class("flex min-h-0 flex-1")], [
      ...(showRail(model) ? [rail(model, h)] : []),
      h.keyed("main")("main", [h.Class("relative flex min-w-0 flex-1 flex-col overflow-hidden"), h.DataAttribute("breakpoint", model.breakpoint)], [
        island(h, "pull"),
        ...(world.offline && world.docId && !world.localVoice ? [offlineBanner(model, h)] : []),
        ...(world.preparing || world.preparationError ? [preparationBanner(model, h)] : []),
        ...(world.speechError ? [speechBanner(model, h)] : []),
        page(model, h),
        // Dragging the player's scrubber or sheet must never reload mid-reading.
        island(h, "player", [h.DataAttribute("no-pull-refresh", "true")]),
      ]),
    ]),
    ...(showTabs(model) ? [tabBar(model, h)] : []),
    ...(world.shortcutsOpen ? [shortcutsDialog(h)] : []),
    toast(model, h),
  ]);
};

export const view = (model: Model, h: H): Document => ({
  title: "ReadAloud",
  // The page's #root, as the React app drew into it.
  body: h.div([h.Id("root")], [frame(model, h)]),
});
