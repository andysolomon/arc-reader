/**
 * VIEW: Clone and Design, a pure function of the Model. Markup and classes are the React tool's
 * (components/studio/VoiceWorkshop.tsx before the move).
 */
import { Effect, Option } from "effect";
import { Mount } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { DESIGN_SETTINGS } from "../../lib/voiceDesign";
import { button } from "../../view/kit";
import { voiceAvatar } from "../../view/voicePortrait";
import { FIELD, PANEL, errorNotice, field, recorder } from "../parts";
import { fromPassage } from "../reference";
import { view as scriptView } from "../script/view";
import { AudioFile, Message, type Design, type Model } from "./model";

type H = HtmlBuilder<Message>;

/** Play the chosen or recorded sample in the page, and let go of it when the preview goes. */
export const PreviewSample = Mount.define("PreviewSample", {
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

const sentenceCase = (token: string) => token.charAt(0).toUpperCase() + token.slice(1);
const quoted = (phrases: ReadonlyArray<string>) => phrases.map((p) => `“${p}”`).join(", ");

/** All six settings the model accepts, flagging the ones left to chance, then everything it can't express. */
const designSummary = (h: H, design: Design): Html =>
  h.section([h.AriaLabel("How VoiceStudio read your description"), h.Class("rounded-control bg-bg3 p-4 text-sm")], [
    h.dl([h.Class("grid grid-cols-[auto_1fr] gap-x-4 gap-y-2")], DESIGN_SETTINGS.map((setting) => {
      const value = design.attrs[setting.key];
      const set = !!value && value !== "Auto";
      const heard = design.heard[setting.key] ?? [];
      return h.keyed("div")(setting.key, [h.Class("contents")], [
        h.dt([h.Class("text-fg2")], [setting.label]),
        h.dd([], set
          ? [sentenceCase(value), ...(heard.length ? [h.span([h.Class("text-fg2")], [` · from ${quoted(heard)}`])] : [])]
          : setting.hint
            ? [h.span([h.Class("text-accent")], ["Not set, so the model picks."]), " ", h.span([h.Class("text-fg2")], [setting.hint])]
            : [h.span([h.Class("text-fg2")], ["unset" in setting && setting.unset ? setting.unset : "Auto"])]),
      ]);
    })),
    ...(design.ignored.length ? [h.div([h.Class("mt-4 border-t border-line pt-3")], [
      h.p([], [`Ignored: ${quoted(design.ignored)}`]),
      h.p([h.Class("mt-1 text-fg2")], ["Designed voices can only use the settings above. To capture a delivery or personality, ", h.a([h.Class("underline"), h.Href("/studio/clone")], ["clone a recording"]), " of it instead."]),
    ])] : []),
  ]);

const cloneFields = (model: Model, h: H): ReadonlyArray<Html> => {
  const busy = model.work._tag !== "Idle";
  return [
    h.submodel({ slotId: "script", model: model.script, view: scriptView, toParentMessage: (message) => Message.GotScriptMessage({ message }) }),
    recorder(h, { mic: model.mic, disabled: busy, error: model.micError, onRecord: Message.ClickedRecord(), onStop: Message.ClickedStopRecording() }),
    field(h, "Reference audio or video", h.input([h.Class(FIELD), h.Type("file"), h.Accept("audio/*,video/*"), h.Disabled(busy), h.OnFileChange((files) => Message.ChoseFile({ file: Option.fromNullishOr(files[0]) }))])),
    ...Option.match(model.chosen, {
      onNone: () => [],
      onSome: ({ id, file }) => [
        h.p([h.Class("text-sm text-fg2")], [file.name]),
        h.keyed("audio")(`preview-${id}`, [h.Class("w-full"), h.Controls(true), h.AriaLabel("Recording preview"), h.OnMount(PreviewSample({ file }))], []),
      ],
    }),
    field(h, "Words spoken in the sample (optional)", h.textarea([
      h.Class(FIELD), h.Rows(3), h.Value(model.reference), h.Placeholder("Leave blank to transcribe automatically."),
      h.OnInput((reference) => Message.ChangedReference({ reference })),
    ])),
    ...(fromPassage(model) ? [h.p([h.Class("-mt-3 text-sm text-fg2")], ["Filled in from the passage you read. Edit it if you strayed from the script."])] : []),
  ];
};

const designFields = (model: Model, h: H): ReadonlyArray<Html> => [
  field(h, "Describe your voice", h.textarea([
    h.Class(FIELD), h.Rows(4), h.Maxlength(2000), h.Value(model.description), h.Placeholder("A middle-aged British woman with a low pitch."),
    h.OnInput((description) => Message.ChangedDescription({ description })),
  ])),
  button(h, { className: "self-start", disabled: !model.description.trim(), loading: model.work._tag !== "Idle", onClick: Message.ClickedInterpret() }, ["Interpret description"]),
  ...Option.match(model.design, { onNone: () => [], onSome: (design) => [designSummary(h, design)] }),
];

/** The whole tool, as Studio's frame embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const clone = model.mode === "clone";
  const saved = model.saved;
  return h.div([h.Class(`${PANEL} flex flex-col gap-5`)], [
    h.div([], [
      h.h2([h.Class("font-serif text-xl")], [clone ? "Clone a voice" : "Design a voice"]),
      h.p([h.Class("mt-2 text-sm text-fg2")], [clone
        ? "Record yourself reading the passage below, or upload a clear, single-speaker sample. Around 10–20 seconds works well."
        : "Describe a voice, review the attributes VoiceStudio recognizes, then save it for reading and dubbing."]),
    ]),
    field(h, "Voice name", h.input([h.Class(FIELD), h.Value(model.name), h.Maxlength(100), h.Placeholder("My narrator"), h.OnInput((name) => Message.ChangedName({ name }))])),
    ...(clone ? cloneFields(model, h) : designFields(model, h)),
    // Saving is final until something changes: a second press would create a duplicate voice on the server.
    h.div([h.Class("flex flex-wrap items-center gap-3")], [
      button(h, {
        variant: "primary",
        disabled: Option.isSome(saved) || !model.name.trim() || (clone ? Option.isNone(model.chosen) : Option.isNone(model.design)),
        loading: model.work._tag !== "Idle",
        onClick: Message.ClickedSave(),
      }, [Option.isSome(saved) ? "Saved" : "Save voice"]),
      ...Option.match(saved, {
        onNone: () => [],
        onSome: ({ name }) => [h.span([h.Class("inline-flex items-center gap-2.5")], [
          ...Option.match(model.savedAvatar, { onNone: () => [], onSome: ({ voice, image }) => [voiceAvatar(h, { ...voice, tags: voice.tags ? [...voice.tags] : undefined }, { size: 36, image })] }),
          h.a([h.Class("text-sm underline"), h.Href("/voices")], [`Choose ${name} in Voices`]),
        ])],
      }),
    ]),
    h.p([h.Role("status"), h.Class("text-sm text-fg2")], [model.status]),
    ...errorNotice(h, model.error),
  ]);
});
