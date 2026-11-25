/**
 * Browser-free tests for the Settings page: settings saved through Commands, the speech server
 * fields, the provider keys, the engine, and the page through Scene.
 */
import { Option } from "effect";
import { Scene, Story } from "foldkit";
import { describe, expect, test } from "vitest";
import { SaveKey, SelectEngine, SetSetting } from "./commands";
import { Message, type Model, type Stores } from "./model";
import { init, update } from "./update";
import { SettingsSlot, view } from "./view";

const STORES: Stores = {
  abilities: { openai: false, speechApi: true, bundled: false },
  values: {
    theme: "dark", playerStyle: "capsule", highlightStyle: "block", composeLayout: "centered", defaultSpeed: 1, autoplayShare: true, showCovers: true,
    linkToasts: true, openaiModel: "gpt-4o-mini-tts", wordTimings: false, summaryModel: "muse-spark", engine: "omnivoice", apiKey: "ra_live_abcdefghijklmnop1234",
    speechServer: "", speechServerKey: "",
  },
  voice: { id: "phonon:Easton", name: "Easton", hue: 200, engine: "phonon" },
  voiceImage: null,
  engines: [{ id: "omnivoice", label: "OmniVoice", available: true, cloning: true }, { id: "voxcpm2", label: "VoxCPM2", available: true, cloning: true }],
  activeEngine: "omnivoice",
  hasDoc: false,
  keys: { llm: { configured: true, source: "saved", hint: "ab12" }, jev: null, gemini: { configured: false, source: null, hint: null } },
};
const open = (stores: Partial<Stores> = {}): Model => update(init().model, Message.ChangedStores({ stores: { ...STORES, ...stores } })).model;

/** Every slot the page lends React. */
const lent = [Scene.Mount.resolve(SettingsSlot({ slot: "settings-storage" }), Message.MountedSlot()), Scene.Mount.resolve(SettingsSlot({ slot: "settings-usage" }), Message.MountedSlot())];

describe("update", () => {
  test("opening asks for the keys and the docs list; nothing shows until the stores arrive", () => {
    expect(init().commands?.map((command) => command.name)).toEqual(["LoadProviderKeys", "ShowDocs"]);
    expect(Option.isNone(init().model.stores)).toBe(true);
  });

  test("the speech server is saved when the field is left, and refused when it isn't an address", () => {
    const typed = update(open({ abilities: { ...STORES.abilities, bundled: true } }), Message.ChangedSpeechServerDraft({ value: " https://mac.ts.net:3900/ " })).model;
    const left = update(typed, Message.LeftSpeechServer());
    expect(left.commands?.map((c) => [c.name, c.args])).toEqual([["SetSetting", { key: "speechServer", value: "https://mac.ts.net:3900" }]]);
    const bad = update(update(open(), Message.ChangedSpeechServerDraft({ value: "ftp://nope" })).model, Message.LeftSpeechServer());
    expect(bad.commands?.map((c) => c.name)).toEqual(["SettingsToast"]);
    expect(bad.model.speechServerDraft).toBe("");
  });

  test("a key is saved once, and the form closes when the server keeps it", () => {
    Story.story(
      update,
      Story.given(open()),
      Story.message(Message.ChangedKeyDraft({ provider: "gemini", draft: "AIza-key" })),
      Story.message(Message.SubmittedKey({ provider: "gemini" })),
      Story.Command.expectExact(SaveKey({ provider: "gemini", key: "AIza-key" })),
      Story.Command.resolve(SaveKey, Message.SavedKey({ provider: "gemini" })),
      Story.model((model: Model) => expect(model.forms.gemini).toEqual({ editing: false, draft: "", busy: false, error: "" })),
    );
    const busy = update(update(open(), Message.ChangedKeyDraft({ provider: "gemini", draft: "k" })).model, Message.SubmittedKey({ provider: "gemini" })).model;
    expect(update(busy, Message.SubmittedKey({ provider: "gemini" })).commands ?? []).toEqual([]);
  });

  test("the engine already in use isn't asked for again; one change at a time", () => {
    expect(update(open(), Message.ClickedEngine({ id: "omnivoice" })).commands ?? []).toEqual([]);
    const switching = update(open(), Message.ClickedEngine({ id: "voxcpm2" }));
    expect(switching.commands?.map((c) => c.args)).toEqual([{ id: "voxcpm2" }]);
    expect(update(switching.model, Message.ClickedEngine({ id: "omnivoice" })).commands ?? []).toEqual([]);
    void SelectEngine;
  });
});

describe("view", () => {
  test("themes, the controls, a configured key, an unconfigured one, and the hidden sections", () => {
    Scene.scene({ update, view }, Scene.given(open()),
      ...lent,
      Scene.expect(Scene.role("heading", { name: "Settings" })).toExist(),
      Scene.expect(Scene.role("radio", { name: "Capsule" })).toHaveAttr("aria-checked", "true"),
      Scene.expect(Scene.role("switch", { name: "Browser voice only" })).toHaveAttr("aria-checked", "false"),
      Scene.expect(Scene.role("button", { name: "Replace OpenCode Go key" })).toExist(),
      Scene.expect(Scene.label("Gemini API key")).toExist(),
      Scene.expect(Scene.label("TypeSafe API key")).toBeAbsent(),
      Scene.expect(Scene.role("group", { name: "Saved-voice engine" })).toExist(),
      Scene.expect(Scene.label("Speech server address")).toBeAbsent(),
      Scene.expect(Scene.role("link", { name: "Set up the Linux client" })).toHaveAttr("href", "/linux"),
      Scene.click(Scene.role("switch", { name: "Covers" })),
      Scene.Command.resolve(SetSetting, Message.CompletedSetting()),
    );
  });
});
