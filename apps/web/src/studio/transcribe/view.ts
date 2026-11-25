/**
 * VIEW: Transcribe and Dictate, a pure function of the Model. Markup and classes are the React
 * tool's (components/studio/Transcription.tsx and its shared parts before the move).
 */
import { Effect, Option } from "effect";
import { Mount } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { button } from "../../view/kit";
import { AudioFile, Message, type Model } from "./model";

type H = HtmlBuilder<Message>;

export const FIELD = "w-full rounded-control border border-line bg-bg px-3 py-2.5 text-fg";
export const PANEL = "rounded-panel border border-line bg-bg2 p-5 sm:p-6";

/** Play a chosen or recorded file in the page, and let go of it when the preview goes. */
export const PreviewFile = Mount.define("PreviewFile", {
  args: { file: AudioFile },
  messages: [Message.CompletedPreview],
  execute: ({ element, file }) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => { const url = URL.createObjectURL(file); (element as HTMLAudioElement).src = url; return url; }),
        (url) => Effect.sync(() => URL.revokeObjectURL(url)),
      );
      return Message.CompletedPreview();
    }),
});

const field = (h: H, label: string, control: Html): Html =>
  h.label([h.Class("flex min-w-0 flex-col gap-2 text-sm")], [h.span([h.Class("text-fg2")], [label]), control]);

const errorNotice = (h: H, error: string): ReadonlyArray<Html> =>
  error ? [h.p([h.Role("alert"), h.Class("rounded-control border border-line bg-bg3 p-3 text-sm text-danger")], [error])] : [];

/** The microphone's button and its seconds, as Studio's Recorder drew them. */
const recorder = (model: Model, h: H): Html => {
  const { mic } = model;
  const recording = mic._tag === "Recording";
  return h.div([h.Class("flex flex-col gap-2")], [
    h.div([h.Class("flex flex-wrap items-center gap-3")], [
      button(h, {
        disabled: model.work._tag !== "Idle" && !recording,
        loading: mic._tag === "Starting" || mic._tag === "Finishing",
        onClick: recording ? Message.ClickedStopRecording() : Message.ClickedRecord(),
      }, [recording ? "Stop recording" : "Record microphone"]),
      ...(recording ? [h.span([h.Role("status"), h.Class("text-sm text-fg2")], [`Recording · ${mic.seconds}s`])] : []),
    ]),
    ...errorNotice(h, model.micError),
  ]);
};

const transcript = (model: Model, h: H, segments: number): ReadonlyArray<Html> => {
  const empty = !model.text.trim();
  const busy = model.work._tag !== "Idle";
  return [
    field(h, "Transcript", h.textarea([h.Class(FIELD), h.Rows(10), h.Value(model.text), h.OnInput((text) => Message.ChangedText({ text }))])),
    h.div([h.Class("flex flex-wrap gap-3")], [
      button(h, { disabled: empty || busy, onClick: Message.ClickedSave() }, ["Save to Library"]),
      button(h, { disabled: empty, onClick: Message.ClickedDownloadText() }, ["Download text"]),
      ...(segments ? [button(h, {
        disabled: model.dirty,
        onClick: Message.ClickedDownloadSubtitles(),
        attrs: model.dirty ? [h.Title("Subtitles use the original timed transcript. Transcribe again to reset edits.")] : [],
      }, ["Download subtitles"])] : []),
    ]),
    ...(model.dirty && segments ? [h.p([h.Class("text-xs text-fg2")], ["Text edits do not update subtitle timings. Download text to keep your edits."])] : []),
  ];
};

/** The whole tool, as Studio's frame embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const busy = model.work._tag !== "Idle";
  return h.div([h.Class(`${PANEL} flex flex-col gap-5`)], [
    h.div([], [
      h.h2([h.Class("font-serif text-xl")], [model.dictate ? "Dictate" : "Transcribe audio"]),
      h.p([h.Class("mt-2 text-sm text-fg2")], [model.dictate
        ? "Speak into your microphone, then stop to turn the recording into editable text. Everything is transcribed by your local VoiceStudio server."
        : "Turn an audio or video file into editable text and timed subtitles."]),
    ]),
    model.dictate
      ? recorder(model, h)
      : field(h, "Audio or video file", h.input([
        h.Class(FIELD), h.Type("file"), h.Accept("audio/*,video/*"), h.Disabled(busy),
        h.OnFileChange((files) => Message.ChoseFile({ file: Option.fromNullishOr(files[0]) })),
      ])),
    ...Option.match(model.chosen, {
      onNone: () => [],
      onSome: ({ id, file }) => [
        // Keyed by the file, so each new one gets its own preview.
        h.keyed("audio")(`preview-${id}`, [h.Class("w-full"), h.Controls(true), h.AriaLabel("Recording preview"), h.OnMount(PreviewFile({ file }))], []),
        h.div([h.Class("flex flex-wrap gap-3")], [
          button(h, { variant: "primary", loading: busy, onClick: Message.ClickedTranscribe() }, [Option.isSome(model.result) ? "Transcribe again" : "Transcribe"]),
          ...(busy ? [button(h, { onClick: Message.ClickedCancel() }, ["Cancel"])] : []),
        ]),
      ],
    }),
    h.p([h.Role("status"), h.Class("text-sm text-fg2")], [model.status]),
    ...errorNotice(h, model.error),
    ...Option.match(model.result, { onNone: () => [], onSome: (result) => transcript(model, h, result.segments?.length ?? 0) }),
  ]);
});
