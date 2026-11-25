/**
 * Browser-free tests for Re-record: loading the voice, the words filled in from the passage,
 * replacing the recording, the microphone's lifetime, the view, and Studio opening it.
 */
import { Option } from "effect";
import { Scene, Story } from "foldkit";
import { describe, expect, test } from "vitest";
import { LoadScript } from "../script/commands";
import { init as studioInit, reflectTool } from "../update";
import { FinishRecording, LoadProfile, Rerecord } from "./commands";
import { Message, type Model } from "./model";
import { managedResources } from "./subscriptions";
import { init, update } from "./update";
import { PreviewRecording, view } from "./view";

const take = new File(["audio"], "recording.webm", { type: "audio/webm" });
const upload = new File(["audio"], "sample.wav", { type: "audio/wav" });
const PASSAGE = { text: "In 1926, Route 66 was founded.", title: "Route 66", url: "https://www.npr.org/1" };

/** My narrator loaded, with a passage on the card. */
const ready = (): Model => {
  const opened = update(init("voice-1").model, Message.SucceededLoadProfile({ profile: { name: "My narrator", kind: "clone" } })).model;
  return update(opened, Message.GotScriptMessage({ message: { _tag: "SucceededLoadScript", asked: 1, script: PASSAGE } })).model;
};

/** A take recorded and closed into a file. */
const recordedTake = (model: Model) => {
  const started = update(model, Message.ClickedRecord()).model;
  const recording = update(started, Message.AcquiredMic({ take: started.takes })).model;
  const finishing = update(recording, Message.ClickedStopRecording()).model;
  return update(finishing, Message.RecordedTake({ take: started.takes, file: take })).model;
};

describe("update", () => {
  test("opening asks for the voice and a passage", () => {
    expect(init("voice-1").commands?.map((command) => [command.name, command.args])).toEqual([["LoadProfile", { id: "voice-1" }], ["LoadScript", { asked: 1, avoid: Option.none() }]]);
    expect(ready().name).toBe("My narrator");
  });

  test("a recording read from the passage fills in its words; typed words are kept; an upload clears a filled-in passage", () => {
    const filled = recordedTake(ready());
    expect(filled.reference).toBe(PASSAGE.text);
    expect(filled.filled).toBe(PASSAGE.text);
    expect(Option.isNone(managedResources.rerecordMic.modelToMaybeRequirements(filled))).toBe(true);
    const typed = recordedTake(update(ready(), Message.ChangedReference({ reference: "My own words" })).model);
    expect(typed.reference).toBe("My own words");
    const uploaded = update(filled, Message.ChoseFile({ file: Option.some(upload) })).model;
    expect(uploaded.reference).toBe("");
  });

  test("Replace sends the new recording, and the name only when it changed", () => {
    Story.story(
      update,
      Story.given(recordedTake(ready())),
      Story.message(Message.ClickedSave()),
      Story.Command.expectExact(Rerecord({ id: "voice-1", file: take, reference: PASSAGE.text, name: "" })),
      Story.Command.resolve(Rerecord, Message.SucceededRerecord({ profile: { name: "My narrator", kind: "clone" } })),
      Story.model((model: Model) => { expect(model.saved).toBe(true); expect(model.status).toBe("My narrator now speaks with the new recording."); }),
    );
    const renamed = update(recordedTake(ready()), Message.ChangedName({ name: "Narrator two" })).model;
    expect(update(renamed, Message.ClickedSave()).commands?.map((command) => command.args)).toEqual([{ id: "voice-1", file: take, reference: PASSAGE.text, name: "Narrator two" }]);
    expect(update(ready(), Message.ClickedSave()).model.error).toBe("Choose or record a new reference clip.");
    void FinishRecording;
  });
});

describe("view", () => {
  test("the voice's form, and Replace once there is a new recording", () => {
    Scene.scene({ update, view }, Scene.given(ready()),
      Scene.expect(Scene.role("heading", { name: "Re-record My narrator" })).toExist(),
      Scene.expect(Scene.label("Voice name")).toHaveValue("My narrator"),
      Scene.expect(Scene.role("region", { name: "Script to read" })).toContainText(PASSAGE.text),
      Scene.expect(Scene.role("button", { name: "Replace recording" })).toBeDisabled(),
      Scene.expect(Scene.role("link", { name: "Cancel" })).toHaveAttr("href", "/voices"),
    );
    Scene.scene({ update, view }, Scene.given(recordedTake(ready())),
      Scene.Mount.resolve(PreviewRecording, Message.CompletedPreview()),
      Scene.expect(Scene.text("Filled in from the passage you read. Edit it if you strayed from the script.")).toExist(),
      Scene.click(Scene.role("button", { name: "Replace recording" })),
      Scene.Command.resolve(Rerecord, Message.SucceededRerecord({ profile: { name: "My narrator", kind: "clone" } })),
      Scene.expect(Scene.role("button", { name: "Saved" })).toBeDisabled(),
      Scene.expect(Scene.role("link", { name: "Back to My narrator in Voices" })).toExist(),
    );
  });

  test("a designed voice has nothing to re-record; a voice that can't be found says so", () => {
    Scene.scene({ update, view }, Scene.given(update(init("voice-2").model, Message.SucceededLoadProfile({ profile: { name: "Ember", kind: "design" } })).model),
      Scene.expect(Scene.text("Ember is a designed voice: it comes from a description, not a recording, so there is nothing to re-record.")).toExist(),
    );
    Scene.scene({ update, view }, Scene.given(update(init("voice-9").model, Message.FailedLoadProfile({ error: "Profile not found" })).model),
      Scene.expect(Scene.role("heading", { name: "Re-record a voice" })).toExist(),
      Scene.expect(Scene.role("alert")).toHaveText("Profile not found"),
      Scene.expect(Scene.role("link", { name: "Back to Voices" })).toExist(),
    );
  });
});

describe("in Studio", () => {
  test("Clone with ?voice= opens Re-record for that voice; another tool lets it go", () => {
    const opened = studioInit({ touch: false, tool: "clone", search: "voice=voice-1" });
    expect(Option.map(opened.model.rerecord, (r) => r.id)).toEqual(Option.some("voice-1"));
    expect(opened.commands?.map((command) => command.name)).toEqual(["CheckReadiness", "LoadTerms", "LoadProfile", "LoadScript"]);
    expect(reflectTool(opened.model, "clone", "voice=voice-1").model).toBe(opened.model);
    expect(Option.isNone(reflectTool(opened.model, "clone", "").model.rerecord)).toBe(true);
    void LoadProfile; void LoadScript;
  });
});
