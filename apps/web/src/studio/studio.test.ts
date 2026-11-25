/**
 * Browser-free tests for the Studio frame: what VoiceStudio's answers mean, `update` through
 * Story, the frame through Scene, and opening and leaving it inside the shell.
 */
import { Option } from "effect";
import { Scene, Story } from "foldkit";
import type { Url } from "foldkit/url";
import { describe, expect, test } from "vitest";
import type { Model as ShellModel } from "../shell/model";
import { update as shellUpdate } from "../shell/update";
import { CheckReadiness, checksFrom } from "./commands";
import { Message, type Check, type Model } from "./model";
import { init as termsInit } from "./terms/update";
import { init, update } from "./update";
import { ToolSlot, toolOf, view } from "./view";

/** The terms all accepted, so the notice shows nothing. */
const TERMS = { ...termsInit().model, loading: { _tag: "Loaded" as const, models: [] } };
const READY: ReadonlyArray<Check> = checksFrom({
  models: { models_ready: true }, asr: { ready: true }, engines: { tts: { active: "omnivoice", backends: [{ id: "omnivoice", supports_cloning: true }] } },
});
const ready = (checks = READY): Model => ({ readiness: { _tag: "Ready", asked: 1, checks }, touch: false, terms: TERMS, tool: Option.none(), rerecord: Option.none(), workshop: Option.none(), dub: Option.none() });
const at = (pathname: string) => (model: Model, h: Parameters<typeof view>[2]) => view(model, { pathname }, h);

describe("readiness", () => {
  test("VoiceStudio's answers become one check per capability", () => {
    expect(READY.every((check) => check.ok)).toBe(true);
    const missing = checksFrom({ models: { models_ready: false }, asr: { ready: false }, engines: { tts: { active: "kitten", backends: [{ id: "kitten" }, { id: "omnivoice", supports_cloning: true }] } } });
    expect(missing.map((check) => `${check.label}: ${check.value}`)).toEqual(["Voice model: download required", "Transcription: model required", "Cloning engine: select a cloning engine in VoiceStudio"]);
  });

  test("opening asks once; Refresh asks again, and waits for the answer", () => {
    expect(init({ touch: false, tool: "gallery", search: "" }).commands?.map((command) => [command.name, command.args])).toEqual([["CheckReadiness", { asked: 1 }], ["LoadTerms", undefined]]);
    Story.story(
      update,
      Story.given(ready()),
      Story.message(Message.ClickedRefresh()),
      Story.model((model: Model) => expect(model.readiness).toEqual({ _tag: "Checking", asked: 2 })),
      Story.Command.resolve(CheckReadiness, Message.FailedCheckReadiness({ asked: 2, error: "VoiceStudio is unavailable." })),
      Story.model((model: Model) => expect(model.readiness._tag).toBe("Unavailable")),
    );
    const checking = update(ready(), Message.ClickedRefresh()).model;
    expect(update(checking, Message.ClickedRefresh()).commands ?? []).toEqual([]);
    // A late answer to an older ask changes nothing.
    expect(update(checking, Message.SucceededCheckReadiness({ asked: 1, checks: READY })).model).toBe(checking);
  });
});

describe("view", () => {
  test("all ready: the checks are for screen readers only, the icon says so, and the open tool's tab is current", () => {
    Scene.scene({ update, view: at("/studio/clone") }, Scene.given(ready()),
      Scene.Mount.resolve(ToolSlot, Message.MountedToolSlot()),
      Scene.expect(Scene.role("heading", { name: "Studio" })).toExist(),
      Scene.expect(Scene.role("status", { name: "VoiceStudio readiness" })).toHaveClass("sr-only"),
      Scene.expect(Scene.role("button", { name: "Refresh VoiceStudio status" })).toBeEnabled(),
      Scene.expect(Scene.role("link", { name: "Clone" })).toHaveAttr("aria-current", "page"),
      Scene.expect(Scene.role("link", { name: "Dub video" })).toHaveAttr("href", "/studio/dub"),
      Scene.click(Scene.role("button", { name: "Refresh VoiceStudio status" })),
      Scene.Command.resolve(CheckReadiness, Message.SucceededCheckReadiness({ asked: 2, checks: READY })),
    );
  });

  test("what is missing is spelled out; an unreachable VoiceStudio says so twice, as Studio always did", () => {
    const missing = READY.map((check) => (check.label === "Transcription" ? { ...check, value: "model required", ok: false } : check));
    Scene.scene({ update, view: at("/studio") }, Scene.given(ready(missing)),
      Scene.Mount.resolve(ToolSlot, Message.MountedToolSlot()),
      Scene.expect(Scene.role("status", { name: "VoiceStudio readiness" })).toHaveText("Transcriptionmodel required"),
    );
    Scene.scene({ update, view: at("/studio") }, Scene.given({ readiness: { _tag: "Unavailable", asked: 1, error: "Failed to fetch" }, touch: true, terms: TERMS, tool: Option.none(), rerecord: Option.none(), workshop: Option.none(), dub: Option.none() } satisfies Model),
      Scene.Mount.resolve(ToolSlot, Message.MountedToolSlot()),
      Scene.expect(Scene.role("alert")).toHaveText("Failed to fetch"),
      Scene.expect(Scene.role("status", { name: "VoiceStudio readiness" })).toHaveText("VoiceStudio is unavailable."),
    );
  });

  test("while asking, Refresh waits", () => {
    Scene.scene({ update, view: at("/studio") }, Scene.given({ readiness: { _tag: "Checking", asked: 1 }, touch: false, terms: TERMS, tool: Option.none(), rerecord: Option.none(), workshop: Option.none(), dub: Option.none() } satisfies Model),
      Scene.Mount.resolve(ToolSlot, Message.MountedToolSlot()),
      Scene.expect(Scene.role("button", { name: "Refresh VoiceStudio status" })).toBeDisabled(),
      Scene.expect(Scene.role("status", { name: "VoiceStudio readiness" })).toHaveText("Checking VoiceStudio…"),
    );
  });

  test("an unknown tool shows the gallery", () => {
    expect([toolOf("/studio"), toolOf("/studio/dub"), toolOf("/studio/nope"), toolOf("/studio/clone/")]).toEqual(["gallery", "dub", "gallery", "clone"]);
  });
});

describe("in the shell", () => {
  const url = (pathname: string): Url => ({ protocol: "http:", host: "app.test", port: Option.none(), pathname, search: Option.none(), hash: Option.none() });
  const world = {
    theme: "dark", themeName: "ReadAloud Dark", scheme: "dark", background: "#161412", railOpen: true, email: null, localVoice: false,
    builtInProxy: true, speechApi: true, audioLimit: 1, libraryCount: 0, docId: null, playing: false, speed: 1, voiceName: "Easton",
    focus: false, menuOpen: false, shortcutsOpen: false, offline: false, preparing: null, preparationError: null, speechError: null, reconnecting: false, toast: null,
  } as const;
  const shell: ShellModel = { pathname: "/library", breakpoint: "sm", world, practice: Option.none(), auth: Option.none(), studio: Option.none(), touch: true };

  test("opens asking VoiceStudio, keeps its frame between tools, and is let go on leaving", () => {
    const opened = shellUpdate(shell, { _tag: "ChangedUrl", url: url("/studio") });
    expect(opened.commands?.map((command) => command.name)).toEqual(["CheckReadiness", "LoadTerms"]);
    expect(Option.map(opened.model.studio, (studio) => studio.touch)).toEqual(Option.some(true));
    const moved = shellUpdate(opened.model, { _tag: "ChangedUrl", url: url("/studio/gallery") });
    expect(moved.model.studio).toBe(opened.model.studio);
    expect(moved.commands ?? []).toEqual([]);
    expect(Option.isNone(shellUpdate(moved.model, { _tag: "ChangedUrl", url: url("/voices") }).model.studio)).toBe(true);
  });
});
