/**
 * Browser-free tests for the Linux page: the surfaces with nothing open and with a reading
 * playing, the controls, and the shell opening and closing it.
 */
import { Option } from "effect";
import { Scene } from "foldkit";
import type { Url } from "foldkit/url";
import { describe, expect, test } from "vitest";
import type { Model as ShellModel } from "../shell/model";
import { update as shellUpdate } from "../shell/update";
import { RunPlayer } from "./commands";
import { Message, type Model, type Playback } from "./model";
import { init, update } from "./update";
import { view } from "./view";

const PLAYING: Playback = {
  hasDoc: true, current: "Pack my box with five dozen liquor jugs!", previous: "The quick brown fox jumps over the lazy dog.",
  playing: true, elapsed: 65, speed: 1.25, percent: 42.5, localVoice: false, highlight: "block",
};
const playing = (): Model => update(init(), Message.ChangedPlayback({ playback: PLAYING })).model;

describe("update", () => {
  test("the controls and the Waybar wheel go to the player", () => {
    expect(update(playing(), Message.ClickedPlayer({ action: "next" })).commands?.map((c) => [c.name, c.args])).toEqual([["RunLinuxPlayer", { action: "next" }]]);
    expect(update(playing(), Message.WheeledWaybar({ faster: false })).commands?.map((c) => c.args)).toEqual([{ action: "slower" }]);
  });
});

describe("view", () => {
  test("nothing open: idle everywhere", () => {
    Scene.scene({ update, view }, Scene.given(update(init(), Message.ChangedPlayback({ playback: { ...init().playback, current: "Nothing playing. Open a document in the Reader first." } })).model),
      Scene.expect(Scene.role("button", { name: "ReadAloud: idle" })).toExist(),
      Scene.expect(Scene.role("group", { name: "mako notification" })).toContainText("idle"),
      Scene.expect(Scene.role("status")).toHaveText("API unreachable → falls back to Piper and shows “local voice”"),
    );
  });

  test("playing: the time heard, the sentence, the progress, and Pause", () => {
    Scene.scene({ update, view }, Scene.given(playing()),
      Scene.expect(Scene.role("button", { name: "ReadAloud: speaking, 1:05" })).toExist(),
      Scene.expect(Scene.role("group", { name: "mako notification" })).toContainText("now · speaking"),
      Scene.expect(Scene.text("1:05 · 1.25×")).toExist(),
      Scene.expect(Scene.role("button", { name: "Pause" })).toExist(),
      Scene.click(Scene.role("button", { name: "Next sentence" })),
      Scene.Command.resolve(RunPlayer, Message.CompletedPlayerAction()),
    );
  });
});

describe("in the shell", () => {
  const url = (pathname: string): Url => ({ protocol: "http:", host: "app.test", port: Option.none(), pathname, search: Option.none(), hash: Option.none() });
  const world = {
    theme: "dark", themeName: "ReadAloud Dark", scheme: "dark", background: "#161412", railOpen: true, email: null, localVoice: false,
    builtInProxy: true, speechApi: true, audioLimit: 1, libraryCount: 0, docId: null, playing: false, speed: 1, voiceName: "Easton",
    focus: false, menuOpen: false, shortcutsOpen: false, offline: false, preparing: null, preparationError: null, speechError: null, reconnecting: false, toast: null,
  } as const;
  const shell: ShellModel = { pathname: "/settings", breakpoint: "lg", world, practice: Option.none(), auth: Option.none(), studio: Option.none(), linux: Option.none(), settings: Option.none(), touch: false };

  test("opens on /linux and is let go on leaving", () => {
    const opened = shellUpdate(shell, { _tag: "ChangedUrl", url: url("/linux") }).model;
    expect(Option.isSome(opened.linux)).toBe(true);
    expect(Option.isNone(shellUpdate(opened, { _tag: "ChangedUrl", url: url("/") }).model.linux)).toBe(true);
  });
});
