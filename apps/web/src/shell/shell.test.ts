/**
 * Browser-free tests for the shell: `update` called directly and through Story, the frame
 * through Scene, and the keyboard map as a table. The e2e suite checks the same frame in a
 * real browser, with React drawing into its slots.
 */
import { Option } from "effect";
import { Scene, Story } from "foldkit";
import type { Url } from "foldkit/url";
import { describe, expect, test } from "vitest";
import { init as practiceInit } from "../practice/update";
import { CycleTheme, LoadPractice, RefreshLibrary, NavigateTo, RetryPreparation, RunPlayerAction, SetRailOpen } from "./commands";
import { Message, type Model, type World } from "./model";
import { shortcutFor } from "./shortcuts";
import { managedResources } from "./subscriptions";
import { init, toastOffset, update } from "./update";
import { HoldShortcuts, Island, view } from "./view";

const WORLD: World = {
  theme: "dark", themeName: "ReadAloud Dark", scheme: "dark", background: "#161412",
  railOpen: true, email: null, localVoice: false, builtInProxy: true, speechApi: true, audioLimit: 1, libraryCount: 3,
  docId: null, playing: false, speed: 1, voiceName: "Easton",
  focus: false, menuOpen: false, shortcutsOpen: false, offline: false,
  preparing: null, preparationError: null, speechError: null, reconnecting: false, toast: null,
};

const url = (pathname: string, search?: string): Url => ({
  protocol: "http:", host: "app.test", port: Option.none(), pathname,
  search: search === undefined ? Option.none() : Option.some(search), hash: Option.none(),
});

const at = (pathname: string, world: Partial<World> = {}, breakpoint: Model["breakpoint"] = "lg"): Model =>
  ({ pathname, breakpoint, world: { ...WORLD, ...world }, practice: Option.none(), auth: Option.none(), studio: Option.none(), linux: Option.none(), settings: Option.none(), touch: false });

const names = (model: Model, message: Message) => update(model, message).commands?.map((command) => command.name) ?? [];
const commandsOf = (model: Model, message: Message) => update(model, message).commands?.map((command) => [command.name, command.args]) ?? [];

const PRACTICE_FLAGS = { stored: null, today: "2026-11-24" };

describe("init", () => {
  test("paints the theme and loads what the app shows everywhere", () => {
    const { model, commands } = init({ breakpoint: "lg", world: WORLD, touch: false }, url("/"));
    expect(model.pathname).toBe("/");
    expect(commands?.map((command) => command.name).sort()).toEqual(["ApplyTheme", "ChooseAudioLimit", "LoadVoices", "RefreshLibrary", "WatchBooks"]);
  });

  test("sends an unknown page back to the front door, in place", () => {
    const { commands } = init({ breakpoint: "lg", world: WORLD, touch: false }, url("/nowhere"));
    expect(commands?.filter((command) => command.name === "NavigateTo").map((command) => command.args)).toEqual([{ path: "/", replace: true }]);
  });

  test("opened on Practice, reads its progress first", () => {
    expect(init({ breakpoint: "sm", world: WORLD, touch: false }, url("/practice")).commands?.map((command) => command.name)).toContain("LoadPractice");
  });
});

describe("links", () => {
  test("a page of the app opens in the app; anything else on the server loads; another site loads", () => {
    expect(commandsOf(at("/"), Message.RequestedUrl({ request: { _tag: "Internal", url: url("/voices", "tab=mine") } }))).toEqual([["NavigateTo", { path: "/voices?tab=mine", replace: false }]]);
    expect(commandsOf(at("/"), Message.RequestedUrl({ request: { _tag: "Internal", url: url("/api/books/1/file") } }))).toEqual([["Load", { href: "/api/books/1/file" }]]);
    expect(commandsOf(at("/"), Message.RequestedUrl({ request: { _tag: "External", href: "https://npr.org" } }))).toEqual([["Load", { href: "https://npr.org" }]]);
  });

  test("moving between pages refreshes the open sidebar's list, and nothing on a phone", () => {
    expect(names(at("/compose"), Message.ChangedUrl({ url: url("/library") }))).toEqual(["RefreshLibrary"]);
    expect(names(at("/compose", { railOpen: false }), Message.ChangedUrl({ url: url("/library") }))).toEqual([]);
    expect(names(at("/compose", {}, "sm"), Message.ChangedUrl({ url: url("/library") }))).toEqual([]);
  });
});

describe("the share page", () => {
  test("what the share sheet sent is imported once, on arrival", () => {
    expect(commandsOf(at("/library", {}, "sm"), Message.ChangedUrl({ url: url("/read/new", "title=Shared&text=Hello") }))).toEqual([["ImportShared", { search: "title=Shared&text=Hello" }]]);
    expect(names(at("/read/new", {}, "sm"), Message.ChangedUrl({ url: url("/read/new", "text=Again") }))).toEqual([]);
    expect(init({ breakpoint: "sm", world: WORLD, touch: false }, url("/read/new", "url=https%3A%2F%2Fnpr.org")).commands?.map((command) => command.name)).toContain("ImportShared");
  });

  test("stands two lines in for the text, with no React page under it", () => {
    Scene.scene({ update, view }, Scene.given(at("/read/new", {}, "sm")),
      ...lent("pull", "player"),
      Scene.expect(Scene.role("region", { name: "Opening shared content" })).toHaveAttr("aria-busy", "true"),
    );
  });
});

describe("Practice", () => {
  test("starts afresh on arrival, and lets go of everything on leaving", () => {
    Story.story(
      update,
      Story.given(at("/compose")),
      Story.message(Message.ChangedUrl({ url: url("/practice") })),
      Story.Command.resolve(RefreshLibrary, Message.CompletedRefresh()),
      Story.Command.resolve(LoadPractice, Message.LoadedPractice({ flags: PRACTICE_FLAGS })),
      Story.model((model: Model) => expect(Option.isSome(model.practice)).toBe(true)),
    );
    const open = { ...at("/practice"), practice: Option.some(practiceInit(PRACTICE_FLAGS).model) };
    const left = update(open, Message.ChangedUrl({ url: url("/library") })).model;
    expect(Option.isNone(left.practice)).toBe(true);
    // The microphone is released with it.
    expect(Option.isNone(managedResources.mic.modelToMaybeRequirements(left))).toBe(true);
  });

  test("progress read after Practice was left is dropped, and a second read changes nothing", () => {
    expect(Option.isNone(update(at("/library"), Message.LoadedPractice({ flags: PRACTICE_FLAGS })).model.practice)).toBe(true);
    const open = { ...at("/practice"), practice: Option.some(practiceInit(PRACTICE_FLAGS).model) };
    expect(update(open, Message.LoadedPractice({ flags: { ...PRACTICE_FLAGS, today: "2030-01-01" } })).model).toBe(open);
  });
});

describe("the stores", () => {
  test("a new theme is painted, the same one is not", () => {
    expect(names(at("/"), Message.ChangedWorld({ world: { ...WORLD, theme: "light", scheme: "light" } }))).toEqual(["ApplyTheme"]);
    expect(names(at("/"), Message.ChangedWorld({ world: WORLD }))).toEqual([]);
  });

  test("opening the sidebar catches its list up; a new audio limit is applied", () => {
    expect(names(at("/", { railOpen: false }), Message.ChangedWorld({ world: WORLD }))).toEqual(["RefreshLibrary"]);
    expect(commandsOf(at("/"), Message.ChangedWorld({ world: { ...WORLD, audioLimit: "max" } }))).toEqual([["ChooseAudioLimit", { limit: "max" }]]);
  });

  test("a preparation that opens on Retry shows its document", () => {
    Story.story(
      update,
      Story.given(at("/library", { preparationError: "The server is busy." })),
      Story.message(Message.ClickedRetryPreparation()),
      Story.Command.resolve(RetryPreparation, Message.CompletedRetryPreparation({ docId: "doc-1" })),
      Story.Command.expectExact(NavigateTo({ path: "/read/doc-1", replace: false })),
      Story.Command.resolve(NavigateTo, Message.CompletedNavigate()),
    );
  });
});

describe("keys", () => {
  const free = { hasDoc: true, overlayOpen: false, onReader: true };
  test.each([
    [{ key: " ", typing: false, modified: false }, free, "TogglePlayback"],
    [{ key: " ", typing: true, modified: false }, free, null],
    [{ key: " ", typing: false, modified: false }, { ...free, hasDoc: false }, null],
    [{ key: "ArrowRight", typing: false, modified: true }, free, null],
    [{ key: "[", typing: false, modified: false }, free, "Slower"],
    [{ key: "f", typing: false, modified: false }, { ...free, onReader: false }, null],
    [{ key: "F", typing: false, modified: false }, free, "ToggleFocus"],
    [{ key: "?", typing: false, modified: false }, { ...free, hasDoc: false }, "ToggleShortcuts"],
    [{ key: "/", typing: false, modified: false }, { ...free, hasDoc: false }, "SearchLibrary"],
    [{ key: "Escape", typing: true, modified: false }, { ...free, overlayOpen: true }, "CloseOverlays"],
    [{ key: "Escape", typing: false, modified: false }, free, null],
  ] as const)("%o in %o is %s", (press, context, shortcut) => {
    expect(shortcutFor(press, context)).toBe(shortcut);
  });

  test("Esc in the keyboard sheet closes only the sheet; / opens the Library and its search", () => {
    expect(commandsOf(at("/", { shortcutsOpen: true }), Message.PressedShortcut({ shortcut: "CloseOverlays" }))).toEqual([["RunPlayerAction", { action: "closeShortcuts" }]]);
    expect(commandsOf(at("/read/a", { focus: true }), Message.PressedShortcut({ shortcut: "CloseOverlays" }))).toEqual([["RunPlayerAction", { action: "closeOverlays" }]]);
    expect(names(at("/compose"), Message.PressedShortcut({ shortcut: "SearchLibrary" }))).toEqual(["NavigateTo", "FocusLibrarySearch"]);
    expect(names(at("/library"), Message.PressedShortcut({ shortcut: "SearchLibrary" }))).toEqual(["FocusLibrarySearch"]);
  });
});

describe("the toast", () => {
  test("clears the player, and on a phone the bar of screens", () => {
    expect(toastOffset(at("/"))).toBe(24);
    expect(toastOffset(at("/", { docId: "a" }))).toBe(156);
    expect(toastOffset(at("/", {}, "sm"))).toBe(96);
    expect(toastOffset(at("/", { docId: "a" }, "sm"))).toBe(184);
    expect(toastOffset(at("/auth", { docId: "a" }, "sm"))).toBe(24);
  });
});

/** The slots React fills, each lent once the frame is drawn. */
const lent = (...slots: Array<"page" | "sidebar" | "player" | "pull">) =>
  slots.map((slot) => Scene.Mount.resolve(Island({ slot }), Message.MountedIsland()));

describe("view", () => {
  test("a wide screen: the open sidebar marks the page you are on, and collapses", () => {
    Scene.scene({ update, view }, Scene.given(at("/library")),
      ...lent("pull", "sidebar", "page", "player"),
      Scene.expect(Scene.role("navigation", { name: "Primary" })).toHaveAttr("data-open", "true"),
      Scene.expect(Scene.role("link", { name: /^Library/ })).toHaveAttr("aria-current", "page"),
      Scene.expect(Scene.role("link", { name: "Voices" })).toHaveAttr("href", "/voices"),
      Scene.expect(Scene.role("button", { name: "Switch theme (current: ReadAloud Dark)" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Sign in" })).toExist(),
      Scene.click(Scene.role("button", { name: "Collapse sidebar" })),
      Scene.Command.resolve(SetRailOpen, Message.CompletedChangeSettings()),
      Scene.click(Scene.role("button", { name: /Switch theme/ })),
      Scene.Command.resolve(CycleTheme, Message.CompletedChangeSettings()),
    );
  });

  test("a phone: the bar of screens and Compose on its own, no sidebar", () => {
    Scene.scene({ update, view }, Scene.given(at("/", {}, "sm")),
      ...lent("pull", "page", "player"),
      Scene.expectAll(Scene.all.role("navigation", { name: "Primary" })).toHaveCount(1),
      Scene.expect(Scene.role("link", { name: "Library" })).toHaveAttr("aria-current", "page"),
      Scene.expect(Scene.role("link", { name: "Compose" })).toHaveAttr("href", "/compose"),
      Scene.expect(Scene.role("button", { name: "Collapse sidebar" })).toBeAbsent(),
    );
  });

  test("focus mode and the sign-in page show neither sidebar nor bar", () => {
    Scene.scene({ update, view }, Scene.given(at("/read/a", { focus: true, docId: "a" })),
      ...lent("pull", "page", "player"),
      Scene.expect(Scene.role("navigation")).toBeAbsent(),
    );
    Scene.scene({ update, view }, Scene.given(at("/auth", {}, "sm")),
      ...lent("pull", "page", "player"),
      Scene.expect(Scene.role("navigation")).toBeAbsent(),
    );
  });

  test("the banners say what went wrong and offer what can be done", () => {
    Scene.scene({ update, view }, Scene.given(at("/read/a", { docId: "a", offline: true, speechError: "Easton isn't answering.", preparationError: "The server is busy." })),
      ...lent("pull", "sidebar", "page", "player"),
      Scene.expect(Scene.role("status")).toHaveText("Speech server unreachable — reading with the browser voice. Cached sentences still play."),
      Scene.expect(Scene.text("Easton isn't answering. Playback is paused.")).toExist(),
      Scene.expect(Scene.role("button", { name: "Use browser voice" })).toExist(),
      Scene.expectAll(Scene.all.role("button", { name: "Retry" })).toHaveCount(2),
      Scene.click(Scene.role("button", { name: "Use browser voice" })),
      Scene.Command.resolve(RunPlayerAction, Message.CompletedPlayerAction()),
    );
  });

  test("the keyboard sheet lists every shortcut and holds the focus", () => {
    Scene.scene({ update, view }, Scene.given(at("/", { shortcutsOpen: true })),
      ...lent("pull", "sidebar", "page", "player"),
      Scene.Mount.resolve(HoldShortcuts, Message.CompletedHoldShortcuts()),
      Scene.expect(Scene.role("dialog", { name: "Keyboard shortcuts" })).toExist(),
      Scene.expect(Scene.text("Search library")).toExist(),
      Scene.Subscription.emit(Message.DismissedShortcuts()),
      Scene.Command.resolve(RunPlayerAction, Message.CompletedPlayerAction()),
    );
  });

  test("a link toast opens in a new tab", () => {
    Scene.scene({ update, view }, Scene.given(at("/", { toast: { message: "Read more at NPR", href: "https://npr.org/a" } })),
      ...lent("pull", "sidebar", "page", "player"),
      Scene.expect(Scene.role("link", { name: "Link: Read more at NPR" })).toHaveAttr("target", "_blank"),
    );
  });

  test("Practice is drawn by the shell, with no React slot for the page", () => {
    Scene.scene({ update, view }, Scene.given({ ...at("/practice"), practice: Option.some(practiceInit(PRACTICE_FLAGS).model) }),
      ...lent("pull", "sidebar", "player"),
      Scene.expect(Scene.role("heading", { name: "Practice" })).toExist(),
      Scene.expect(Scene.role("link", { name: "Practice" })).toHaveAttr("aria-current", "page"),
    );
  });
});
