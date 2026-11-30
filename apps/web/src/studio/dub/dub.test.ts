/**
 * Browser-free tests for Dub: the saved draft, following a task, stopping, the script, the
 * render, and the downloads through Scene.
 */
import { Option } from "effect";
import { Scene, Story } from "foldkit";
import { describe, expect, test } from "vitest";
import { init as studioInit, reflectTool } from "../update";
import { SaveDraft, StartRender, TranscribeVideo, UploadVideo, draftFrom, segmentIds } from "./commands";
import { Message, type Draft, type Model } from "./model";
import { subscriptions } from "./subscriptions";
import { init, update } from "./update";
import { view } from "./view";

const clip = new File(["video"], "clip.mp4", { type: "video/mp4" });
const VOICES = [{ id: "voice-1", name: "My narrator" }];
const READY: Draft = { jobId: "dub-1", filename: "clip.mp4", segments: [{ id: 0, start: 0, end: 2.5, text: "Hello from the recording." }], stage: "ready", language: "en", profile: "voice-1" };

/** Opened, with the saved draft read and the voices loaded. */
const opened = (draft: Option.Option<Draft> = Option.none()): Model => {
  const loaded = update(init().model, Message.LoadedDraft({ draft })).model;
  return update(loaded, Message.SucceededLoadProfiles({ profiles: VOICES })).model;
};
const following = (model: Model) => (subscriptions.dubTask.modelToDependencies(model) as { task: Option.Option<unknown> }).task;

describe("the draft", () => {
  test("a stored draft is read back; anything else starts afresh", () => {
    expect(Option.isSome(draftFrom(JSON.stringify(READY)))).toBe(true);
    expect(Option.isNone(draftFrom("{}"))).toBe(true);
    expect(Option.isNone(draftFrom("not json"))).toBe(true);
    expect(init().commands?.map((command) => command.name)).toEqual(["LoadDubDraft", "LoadSavedVoices"]);
  });

  test("every change to the draft is saved, and nothing before it was read", () => {
    expect(update(init().model, Message.LoadedDraft({ draft: Option.some(READY) })).commands ?? []).toEqual([]);
    const edited = update(opened(Option.some(READY)), Message.ChangedLine({ index: 0, text: "A new script." }));
    expect(edited.commands?.map((command) => command.name)).toEqual(["SaveDubDraft"]);
    expect(update(opened(), Message.SavedDraft({ kept: false })).model.storageError).toBe("This browser cannot save your dubbing draft. Keep this page open until the download is ready.");
    void SaveDraft;
  });
});

describe("update", () => {
  test("upload, then follow preparation until the video is ready", () => {
    const chosen = update(opened(), Message.ChoseVideo({ file: Option.some(clip) })).model;
    Story.story(
      update,
      Story.given(chosen),
      Story.message(Message.ClickedUpload()),
      Story.Command.resolve(UploadVideo, Message.SucceededUpload({ jobId: "dub-1", taskId: "prep-1", filename: "clip.mp4" })),
      Story.Command.resolve(SaveDraft, Message.SavedDraft({ kept: true })),
      Story.model((model: Model) => {
        expect(model.work).toEqual({ _tag: "Following", taskId: "prep-1", terminal: "ready" });
        expect(Option.map(model.draft, (d) => d.profile)).toEqual(Option.some("voice-1"));
        expect(Option.isSome(following(model))).toBe(true);
      }),
      Story.message(Message.ProgressedTask({ taskId: "prep-1", status: "Extracting audio…" })),
      Story.model((model: Model) => expect(model.status).toBe("Extracting audio…")),
      Story.message(Message.FinishedTask({ taskId: "prep-1" })),
      Story.Command.resolve(SaveDraft, Message.SavedDraft({ kept: true })),
      Story.model((model: Model) => { expect(model.status).toBe("Video ready. Transcribe it or import subtitles."); expect(Option.map(model.draft, (d) => [d.stage, d.taskId])).toEqual(Option.some(["ready", undefined])); }),
    );
  });

  test("Stop waiting leaves the server task to be resumed; a failed task says why", () => {
    const rendering = update(opened(Option.some(READY)), Message.ClickedRender()).model;
    const started = update(rendering, Message.SucceededStartRender({ taskId: "render-1", language: "en" })).model;
    const stopped = update(started, Message.ClickedStopWaiting()).model;
    expect(stopped.status).toBe("Stopped waiting. Server tasks can be resumed.");
    expect(Option.isNone(following(stopped))).toBe(true);
    expect(update(stopped, Message.ClickedResume()).model.work).toEqual({ _tag: "Following", taskId: "render-1", terminal: "done" });
    const failed = update(started, Message.FailedTask({ taskId: "render-1", error: "Video could not be decoded" })).model;
    expect(failed.error).toBe("Video could not be decoded");
    expect(Option.map(failed.draft, (d) => d.stage)).toEqual(Option.some("rendering"));
  });

  test("a request in flight is aborted by Stop waiting; transcription keeps the source language when it is known", () => {
    const transcribing = update(opened(Option.some(READY)), Message.ClickedTranscribe());
    expect(transcribing.commands?.map((command) => command.name)).toEqual(["TranscribeVideo"]);
    expect(update(transcribing.model, Message.ClickedStopWaiting()).commands?.map((command) => command.name)).toEqual(["TranscribeVideo.Interrupt"]);
    const spanish = update(transcribing.model, Message.SucceededTranscribe({ segments: READY.segments, sourceLang: "es" })).model;
    expect(Option.map(spanish.draft, (d) => d.language)).toEqual(Option.some("es"));
    void TranscribeVideo;
  });

  test("the render sends every line with the chosen voice and its id", () => {
    const edited = update(opened(Option.some(READY)), Message.ChangedLine({ index: 0, text: "A new script." })).model;
    expect(update(edited, Message.ClickedRender()).commands?.map((command) => [command.name, command.args])).toEqual([
      ["StartRender", { jobId: "dub-1", segments: [{ id: 0, start: 0, end: 2.5, text: "A new script." }], profile: "voice-1", language: "en" }],
    ]);
    expect(segmentIds([{ start: 0, end: 1, text: "" }, { id: 7, start: 1, end: 2, text: "" }])).toEqual(["seg_0", "7"]);
    void StartRender;
  });
});

describe("view", () => {
  test("a new dub asks for a video; a finished one offers its downloads in the rendered language", () => {
    Scene.scene({ update, view }, Scene.given(opened()),
      Scene.expect(Scene.role("heading", { name: "Dub a video" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Upload video" })).toBeDisabled(),
    );
    Scene.scene({ update, view }, Scene.given(opened(Option.some({ ...READY, stage: "done", renderedLanguage: "fr" }))),
      Scene.expect(Scene.role("heading", { name: "Your dub is ready" })).toExist(),
      Scene.expect(Scene.role("link", { name: "Download video" })).toHaveAttr("href", "/api/vs/dub/download/dub-1?lang=fr&preserve_bg=true&default_track=fr&include_tracks=fr"),
      Scene.click(Scene.role("checkbox")),
      Scene.expect(Scene.role("link", { name: "Download audio" })).toHaveAttr("href", "/api/vs/dub/download-audio/dub-1?lang=fr&preserve_bg=false"),
    );
  });

  test("the script: each line, the voice, and Render once a voice is chosen", () => {
    Scene.scene({ update, view }, Scene.given(opened(Option.some({ ...READY, profile: "" }))),
      Scene.expect(Scene.label("Line 1 · 0.0–2.5s")).toHaveValue("Hello from the recording."),
      Scene.expect(Scene.role("button", { name: "Render dubbed video" })).toBeDisabled(),
      Scene.expect(Scene.role("button", { name: "Translate script" })).toBeAbsent(),
    );
  });
});

describe("in Studio", () => {
  test("Dub opens reading its draft and the voices, and is let go for another tool", () => {
    const studio = studioInit({ touch: false, tool: "dub", search: "" });
    expect(studio.commands?.map((command) => command.name)).toEqual(["CheckReadiness", "LoadTerms", "LoadDubDraft", "LoadSavedVoices"]);
    expect(Option.isNone(reflectTool(studio.model, "gallery", "").model.dub)).toBe(true);
  });
});
