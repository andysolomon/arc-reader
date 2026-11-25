/**
 * Browser-free tests for Transcribe and Dictate: `update` through Story and direct calls, the
 * microphone's lifetime, the view through Scene, and Studio opening and swapping the tool.
 */
import { Option } from "effect";
import { Scene, Story } from "foldkit";
import { describe, expect, test } from "vitest";
import { init as studioInit, reflectTool } from "../update";
import { DownloadSubtitles, FinishRecording, SaveToLibrary, Transcribe } from "./commands";
import { Message, type Model } from "./model";
import { managedResources } from "./subscriptions";
import { init, update } from "./update";
import { PreviewFile, view } from "./view";

const clip = new File(["audio"], "interview.m4a", { type: "audio/mp4" });
const TIMED = { text: "Hello there.", segments: [{ start: 0, end: 1.2, text: "Hello there." }] };
const micWanted = (model: Model) => Option.isSome(managedResources.dictationMic.modelToMaybeRequirements(model));
const chosen = (model: Model = init(false)) => update(model, Message.ChoseFile({ file: Option.some(clip) })).model;

describe("Transcribe", () => {
  test("a chosen file is transcribed once, and the text is ready to edit", () => {
    Story.story(
      update,
      Story.given(chosen()),
      Story.message(Message.ClickedTranscribe()),
      Story.model((model: Model) => { expect(model.work).toEqual({ _tag: "Transcribing", asked: 1 }); expect(model.status).toBe("Transcribing…"); }),
      Story.Command.expectExact(Transcribe({ asked: 1, file: clip, dictate: false })),
      Story.Command.resolve(Transcribe, Message.SucceededTranscribe({ asked: 1, transcript: TIMED })),
      Story.model((model: Model) => { expect(model.text).toBe("Hello there."); expect(model.status).toBe("Transcript ready."); expect(model.work._tag).toBe("Idle"); }),
    );
    // A second press while one is out sends nothing.
    const transcribing = update(chosen(), Message.ClickedTranscribe()).model;
    expect(update(transcribing, Message.ClickedTranscribe()).commands ?? []).toEqual([]);
    expect(update(transcribing, Message.SucceededTranscribe({ asked: 1, transcript: { text: " " } })).model.status).toBe("No speech detected. Try a clearer recording.");
  });

  test("Cancel stops waiting, and a late answer is dropped", () => {
    const transcribing = update(chosen(), Message.ClickedTranscribe()).model;
    const cancelled = update(transcribing, Message.ClickedCancel());
    expect(cancelled.commands?.map((command) => command.name)).toEqual(["Transcribe.Interrupt"]);
    expect(cancelled.model.status).toBe("Stopped waiting. Server tasks can be resumed.");
    expect(update(cancelled.model, Message.SucceededTranscribe({ asked: 1, transcript: TIMED })).model).toBe(cancelled.model);
  });

  test("edited text keeps its subtitles timed to the original, and saves under the file's name", () => {
    const ready = update(update(chosen(), Message.ClickedTranscribe()).model, Message.SucceededTranscribe({ asked: 1, transcript: TIMED })).model;
    expect(update(ready, Message.ClickedDownloadSubtitles()).commands?.map((command) => command.name)).toEqual(["DownloadSubtitles"]);
    const edited = update(ready, Message.ChangedText({ text: "Hello, there." })).model;
    expect(edited.dirty).toBe(true);
    expect(update(edited, Message.ClickedDownloadSubtitles()).commands ?? []).toEqual([]);
    expect(update(edited, Message.ClickedSave()).commands?.map((command) => [command.name, command.args])).toEqual([["SaveToLibrary", { text: "Hello, there.", title: "interview", domain: "interview.m4a" }]]);
    void DownloadSubtitles; void SaveToLibrary;
  });
});

describe("Dictate", () => {
  test("record, stop, and the take is transcribed at once; the microphone is open only while it is needed", () => {
    const starting = update(init(true), Message.ClickedRecord()).model;
    expect(micWanted(init(true))).toBe(false);
    expect(starting.mic).toEqual({ _tag: "Starting", take: 1 });
    expect(micWanted(starting)).toBe(true);
    const recording = update(update(starting, Message.AcquiredMic({ take: 1 })).model, Message.TickedRecording({ take: 1 })).model;
    expect(recording.mic).toEqual({ _tag: "Recording", take: 1, seconds: 1 });
    Story.story(
      update,
      Story.given(recording),
      Story.message(Message.ClickedStopRecording()),
      Story.Command.resolve(FinishRecording, Message.RecordedTake({ take: 1, file: clip })),
      Story.Command.expectExact(Transcribe({ asked: 1, file: clip, dictate: true })),
      Story.model((model: Model) => { expect(model.mic._tag).toBe("Idle"); expect(micWanted(model)).toBe(false); }),
      Story.Command.resolve(Transcribe, Message.SucceededTranscribe({ asked: 1, transcript: TIMED })),
    );
  });

  test("a microphone that can't open says why", () => {
    const failed = update(update(init(true), Message.ClickedRecord()).model, Message.FailedAcquireMic({ error: "Microphone recording needs a supported browser and HTTPS." })).model;
    expect(failed.mic._tag).toBe("Idle");
    expect(failed.micError).toBe("Microphone recording needs a supported browser and HTTPS.");
  });
});

describe("view", () => {
  test("Transcribe: the file field, then a preview and Transcribe, then the transcript and its downloads", () => {
    Scene.scene({ update, view }, Scene.given(init(false)),
      Scene.expect(Scene.role("heading", { name: "Transcribe audio" })).toExist(),
      Scene.expect(Scene.label("Audio or video file")).toExist(),
      Scene.expect(Scene.role("button", { name: "Transcribe" })).toBeAbsent(),
    );
    const ready = update(update(chosen(), Message.ClickedTranscribe()).model, Message.SucceededTranscribe({ asked: 1, transcript: TIMED })).model;
    Scene.scene({ update, view }, Scene.given(ready),
      Scene.Mount.resolve(PreviewFile, Message.CompletedPreview()),
      Scene.expect(Scene.role("button", { name: "Transcribe again" })).toBeEnabled(),
      Scene.expect(Scene.label("Transcript")).toHaveValue("Hello there."),
      Scene.expect(Scene.role("button", { name: "Download subtitles" })).toBeEnabled(),
      Scene.type(Scene.label("Transcript"), "Hello, there."),
      Scene.expect(Scene.role("button", { name: "Download subtitles" })).toBeDisabled(),
      Scene.expect(Scene.text("Text edits do not update subtitle timings. Download text to keep your edits.")).toExist(),
    );
  });

  test("Dictate: the record button, then the seconds while it records", () => {
    Scene.scene({ update, view }, Scene.given({ ...init(true), mic: { _tag: "Recording", take: 1, seconds: 3 } } satisfies Model),
      Scene.expect(Scene.role("heading", { name: "Dictate" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Stop recording" })).toBeEnabled(),
      Scene.expect(Scene.text("Recording · 3s")).toExist(),
    );
  });
});

describe("in Studio", () => {
  test("opens with its tool, keeps it while it stays, and starts afresh when the other one opens", () => {
    const studio = studioInit({ touch: false, tool: "dictate", search: "" }).model;
    expect(Option.map(studio.tool, (tool) => tool.dictate)).toEqual(Option.some(true));
    expect(reflectTool(studio, "dictate", "").model).toBe(studio);
    expect(Option.map(reflectTool(studio, "transcribe", "").model.tool, (tool) => tool.dictate)).toEqual(Option.some(false));
    expect(Option.isNone(reflectTool(studio, "gallery", "").model.tool)).toBe(true);
  });
});
