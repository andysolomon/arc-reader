/**
 * Browser-free tests for Clone and Design: saving once, the words from the passage, interpreting
 * a description, the Design summary through Scene, and Studio opening the right tool.
 */
import { Option } from "effect";
import { Scene, Story } from "foldkit";
import { describe, expect, test } from "vitest";
import { init as studioInit, reflectTool } from "../update";
import { InterpretDescription, SaveVoice } from "./commands";
import { Message, type Design, type Model } from "./model";
import { init, update } from "./update";
import { PreviewSample, view } from "./view";

const sample = new File(["audio"], "reference.wav", { type: "audio/wav" });
const DESIGN: Design = {
  attrs: { Gender: "female", Age: "Auto", Pitch: "low pitch", Style: "Auto", EnglishAccent: "Auto", ChineseDialect: "Auto" },
  instruct: "female, low pitch",
  heard: { Gender: ["woman"], Pitch: ["low-pitched"] },
  ignored: ["raspy"],
};
const clone = (): Model => init("clone").model;
const design = (): Model => init("design").model;
const named = (model: Model, name = "New voice") => update(model, Message.ChangedName({ name })).model;

describe("update", () => {
  test("Clone asks for a passage as it opens; Design has nothing to load", () => {
    expect(init("clone").commands?.map((command) => command.name)).toEqual(["LoadScript"]);
    expect(init("design").commands ?? []).toEqual([]);
  });

  test("a clone is saved once; changing the name or the clip allows saving again", () => {
    const ready = update(named(clone()), Message.ChoseFile({ file: Option.some(sample) })).model;
    Story.story(
      update,
      Story.given(ready),
      Story.message(Message.ClickedSave()),
      Story.Command.expectExact(SaveVoice({ mode: "clone", name: "New voice", reference: "", file: Option.some(sample), design: Option.none() })),
      Story.Command.resolve(SaveVoice, Message.SucceededSave({ saved: { id: "voice-9", name: "New voice" } })),
      Story.model((model: Model) => expect(model.status).toBe("New voice saved to Voices.")),
    );
    const saved = update(update(ready, Message.ClickedSave()).model, Message.SucceededSave({ saved: { id: "voice-9", name: "New voice" } })).model;
    expect(update(saved, Message.ClickedSave()).commands ?? []).toEqual([]);
    expect(Option.isNone(named(saved, "Another").saved)).toBe(true);
  });

  test("a design must be interpreted before it is saved, and a new description throws the old reading away", () => {
    const described = update(named(design()), Message.ChangedDescription({ description: "A low-pitched raspy woman" })).model;
    expect(update(described, Message.ClickedSave()).model.error).toBe("Interpret your description first.");
    const interpreting = update(described, Message.ClickedInterpret());
    expect(interpreting.commands?.map((command) => [command.name, command.args])).toEqual([["InterpretDescription", { description: "A low-pitched raspy woman" }]]);
    const interpreted = update(interpreting.model, Message.SucceededInterpret({ design: DESIGN })).model;
    expect(update(interpreted, Message.ClickedSave()).commands?.map((command) => command.name)).toEqual(["SaveVoice"]);
    expect(Option.isNone(update(interpreted, Message.ChangedDescription({ description: "A young man" })).model.design)).toBe(true);
  });
});

describe("view", () => {
  test("Clone: the passage card, the sample's preview, and Save once named", () => {
    const ready = update(named(clone()), Message.ChoseFile({ file: Option.some(sample) })).model;
    Scene.scene({ update, view }, Scene.given(ready),
      Scene.Mount.resolve(PreviewSample, Message.CompletedPreview()),
      Scene.expect(Scene.role("heading", { name: "Clone a voice" })).toExist(),
      Scene.expect(Scene.role("region", { name: "Script to read" })).toExist(),
      Scene.expect(Scene.text("reference.wav")).toExist(),
      Scene.click(Scene.role("button", { name: "Save voice" })),
      Scene.Command.resolve(SaveVoice, Message.SucceededSave({ saved: { id: "voice-9", name: "New voice" } })),
      Scene.expect(Scene.role("button", { name: "Saved" })).toBeDisabled(),
      Scene.expect(Scene.role("link", { name: "Choose New voice in Voices" })).toHaveAttr("href", "/voices"),
    );
  });

  test("Design: every setting, what decided it, what the model picks, and the ignored words", () => {
    const described = update(named(design()), Message.ChangedDescription({ description: "A low-pitched raspy woman" })).model;
    Scene.scene({ update, view }, Scene.given(described),
      Scene.expect(Scene.role("button", { name: "Save voice" })).toBeDisabled(),
      Scene.click(Scene.role("button", { name: "Interpret description" })),
      Scene.Command.resolve(InterpretDescription, Message.SucceededInterpret({ design: DESIGN })),
      Scene.expect(Scene.role("region", { name: "How VoiceStudio read your description" })).toContainText("Female · from “woman”"),
      Scene.expect(Scene.role("region", { name: "How VoiceStudio read your description" })).toContainText("Low pitch · from “low-pitched”"),
      Scene.expectAll(Scene.all.text("Not set, so the model picks.")).toHaveCount(2),
      Scene.expect(Scene.text("Ignored: “raspy”")).toExist(),
      Scene.expect(Scene.role("link", { name: "clone a recording" })).toHaveAttr("href", "/studio/clone"),
      Scene.expect(Scene.role("button", { name: "Save voice" })).toBeEnabled(),
    );
  });
});

describe("in Studio", () => {
  test("Clone and Design open their own tool; Clone with a voice re-records instead", () => {
    const opened = studioInit({ touch: false, tool: "design", search: "" }).model;
    expect(Option.map(opened.workshop, (w) => w.mode)).toEqual(Option.some("design"));
    expect(reflectTool(opened, "design", "").model).toBe(opened);
    const cloning = reflectTool(opened, "clone", "");
    expect(Option.map(cloning.model.workshop, (w) => w.mode)).toEqual(Option.some("clone"));
    expect(cloning.commands?.map((command) => command.name)).toEqual(["LoadScript"]);
    const rerecording = reflectTool(cloning.model, "clone", "voice=voice-1").model;
    expect(Option.isNone(rerecording.workshop)).toBe(true);
    expect(Option.isSome(rerecording.rerecord)).toBe(true);
  });
});
