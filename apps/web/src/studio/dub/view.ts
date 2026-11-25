/**
 * VIEW: Dub, a pure function of the Model. Markup and classes are the React tool's
 * (components/studio/Dubbing.tsx before the move).
 */
import { Option } from "effect";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { idPath, studioUrl } from "../../lib/studio";
import { button } from "../../view/kit";
import { FIELD, PANEL, errorNotice, field } from "../parts";
import { segmentIds } from "./commands";
import { LANGUAGES, Message, type Draft, type Model } from "./model";
import { editable } from "./update";

type H = HtmlBuilder<Message>;

const select = (h: H, { value, disabled, onChange, options }: { value: string; disabled: boolean; onChange: (value: string) => Message; options: ReadonlyArray<readonly [string, string]> }): Html =>
  h.select([h.Class(FIELD), h.Value(value), h.Disabled(disabled), h.OnChange(onChange)],
    options.map(([key, label]) => h.keyed("option")(key, [h.Value(key), h.Selected(key === value)], [label])));

const upload = (model: Model, h: H): ReadonlyArray<Html> => [
  field(h, "Video file", h.input([h.Class(FIELD), h.Type("file"), h.Accept("video/*"), h.Disabled(model.work._tag !== "Idle"), h.OnFileChange((files) => Message.ChoseVideo({ file: Option.fromNullishOr(files[0]) }))])),
  button(h, { className: "self-start", variant: "primary", disabled: Option.isNone(model.file), loading: model.work._tag !== "Idle", onClick: Message.ClickedUpload() }, ["Upload video"]),
];

const job = (model: Model, h: H, draft: Draft): ReadonlyArray<Html> => {
  const busy = model.work._tag !== "Idle";
  const canEdit = editable(model);
  return [
    h.p([h.Class("break-all text-sm")], [`${draft.filename} · ${draft.stage}`]),
    ...(draft.taskId && !busy ? [button(h, { className: "self-start", onClick: Message.ClickedResume() }, ["Resume progress"])] : []),
    ...(draft.stage !== "preparing"
      ? [h.keyed("video")(`video-${draft.jobId}`, [h.Class("max-h-72 w-full rounded-control bg-black"), h.Controls(true), h.Attribute("preload", "metadata"), h.Src(studioUrl(`/dub/media/${idPath(draft.jobId)}`)), h.AriaLabel("Source video")], [])]
      : []),
    h.div([h.Class("flex flex-wrap gap-3")], [
      button(h, { disabled: !canEdit, loading: busy, onClick: Message.ClickedTranscribe() }, ["Transcribe video"]),
      button(h, { disabled: busy || !!draft.taskId, onClick: Message.ClickedStartAnother() }, ["Start another video"]),
      ...(busy ? [button(h, { onClick: Message.ClickedStopWaiting() }, ["Stop waiting"])] : []),
      ...(draft.taskId && !busy ? [button(h, { onClick: Message.ClickedCancelJob() }, ["Cancel server job"])] : []),
    ]),
    // Keyed by the draft's line count and stage, so a chosen file never lingers in the field.
    field(h, "Or import timed subtitles (SRT or VTT)", h.keyed("input")(`subtitles-${draft.segments.length}-${draft.stage}`, [
      h.Class(FIELD), h.Type("file"), h.Accept(".srt,.vtt"), h.Disabled(!canEdit), h.OnFileChange((files) => Message.ChoseSubtitles({ file: Option.fromNullishOr(files[0]) })),
    ], [])),
  ];
};

const script = (model: Model, h: H, draft: Draft): Html => {
  const canEdit = editable(model);
  const ids = segmentIds(draft.segments);
  const profiles = model.profiles._tag === "Loaded" ? model.profiles.profiles : [];
  return h.div([h.Class(`${PANEL} flex flex-col gap-5`)], [
    h.h3([h.Class("font-serif text-xl")], ["Script & voice"]),
    h.div([h.Class("grid gap-4 sm:grid-cols-2")], [
      field(h, "Dub language", select(h, { value: draft.language, disabled: !canEdit, onChange: (language) => Message.ChangedLanguage({ language }), options: LANGUAGES })),
      field(h, "Saved voice", select(h, {
        value: draft.profile, disabled: !canEdit, onChange: (profile) => Message.ChangedProfile({ profile }),
        options: [["", "Choose a voice"], ...profiles.map((p) => [p.id, p.name] as const)],
      })),
    ]),
    ...(profiles.length === 0 ? [h.a([h.Href("/studio/clone"), h.Class("text-sm underline")], ["Clone or design a voice first"])] : []),
    field(h, "Translation", select(h, {
      value: model.provider, disabled: !canEdit, onChange: (provider) => Message.ChangedProvider({ provider: provider === "google" ? "google" : "manual" }),
      options: [["manual", "Keep script / edit manually"], ["google", "Google Translate — sends transcript online"]],
    })),
    ...(model.provider !== "manual" ? [button(h, { className: "self-start", disabled: !canEdit, onClick: Message.ClickedTranslate() }, ["Translate script"])] : []),
    h.div([h.Class("flex max-h-[460px] flex-col gap-3 overflow-y-auto")], draft.segments.map((segment, i) =>
      h.keyed("div")(ids[i]!, [h.Class("contents")], [
        field(h, `Line ${i + 1} · ${segment.start.toFixed(1)}–${segment.end.toFixed(1)}s`,
          h.textarea([h.Rows(2), h.Class(FIELD), h.Disabled(!canEdit), h.Value(segment.text), h.OnInput((text) => Message.ChangedLine({ index: i, text }))])),
      ]))),
    button(h, {
      className: "self-start", variant: "primary",
      disabled: !canEdit || !draft.profile || !draft.segments.some((s) => s.text.trim()),
      onClick: Message.ClickedRender(),
    }, ["Render dubbed video"]),
  ]);
};

const DOWNLOADS = [["download", "Download video"], ["download-audio", "Download audio"], ["srt", "Download subtitles"]] as const;

const ready = (model: Model, h: H, draft: Draft, language: string): Html =>
  h.div([h.Class(`${PANEL} flex flex-col gap-4`)], [
    h.h3([h.Class("font-serif text-xl")], ["Your dub is ready"]),
    h.label([h.Class("flex items-center gap-2 text-sm")], [
      h.input([h.Type("checkbox"), h.Checked(model.preserve), h.OnClick(Message.ToggledPreserve({ preserve: !model.preserve }))]),
      "Preserve background audio",
    ]),
    h.div([h.Class("flex flex-wrap gap-4 text-sm underline")], DOWNLOADS.map(([route, label]) =>
      h.keyed("a")(route, [
        h.Href(studioUrl(`/dub/${route}/${idPath(draft.jobId)}?lang=${idPath(language)}&preserve_bg=${model.preserve}${route === "download" ? `&default_track=${idPath(language)}&include_tracks=${idPath(language)}` : ""}`)),
        h.Download(""),
      ], [label]))),
  ]);

/** The whole tool, as Studio's frame embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const draft = Option.getOrUndefined(model.draft);
  const profilesError = model.profiles._tag === "Failed" ? model.profiles.error : "";
  return h.div([h.Class("flex flex-col gap-5")], [
    h.div([h.Class(`${PANEL} flex flex-col gap-4`)], [
      h.div([], [
        h.h2([h.Class("font-serif text-xl")], ["Dub a video"]),
        h.p([h.Class("mt-2 text-sm text-fg2")], ["Upload, review the timed script, choose a saved voice, and render a new audio track into your video."]),
      ]),
      ...(!model.restored ? [] : draft ? job(model, h, draft) : upload(model, h)),
      h.p([h.Role("status"), h.Class("text-sm text-fg2")], [model.status]),
      ...errorNotice(h, model.error || profilesError || model.storageError),
    ]),
    ...(draft && draft.segments.length > 0 ? [script(model, h, draft)] : []),
    ...(draft?.stage === "done" && draft.renderedLanguage ? [ready(model, h, draft, draft.renderedLanguage)] : []),
  ]);
});
