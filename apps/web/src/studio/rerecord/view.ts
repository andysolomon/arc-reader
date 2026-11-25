/**
 * VIEW: Re-record, a pure function of the Model. Markup and classes are the React tool's
 * (components/studio/RerecordVoice.tsx before the move).
 */
import { Effect, Option } from "effect";
import { Mount } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { button } from "../../view/kit";
import { voiceAvatar } from "../../view/voicePortrait";
import { FIELD, PANEL, errorNotice, field, recorder } from "../parts";
import { fromPassage } from "../reference";
import { view as scriptView } from "../script/view";
import { AudioFile, Message, type Model } from "./model";

type H = HtmlBuilder<Message>;

/** Play the new recording in the page, and let go of it when the preview goes. */
export const PreviewRecording = Mount.define("PreviewRecording", {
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

const backToVoices = (h: H, label: string): Html => h.a([h.Class("text-sm underline"), h.Href("/voices")], [label]);

const form = (model: Model, h: H, name: string): Html => {
  const { saving, saved } = model;
  return h.div([h.Class(`${PANEL} flex flex-col gap-5`)], [
    h.div([], [
      h.div([h.Class("flex items-center gap-3")], [
        ...Option.match(model.avatar, { onNone: () => [], onSome: ({ voice, image }) => [voiceAvatar(h, { ...voice, tags: voice.tags ? [...voice.tags] : undefined }, { size: 52, image })] }),
        h.h2([h.Class("font-serif text-xl")], [`Re-record ${name}`]),
      ]),
      h.p([h.Class("mt-3 text-sm text-fg2")], [`Record yourself reading the passage below, or upload a new clear, single-speaker sample. It replaces the current one; documents set to ${name} keep the voice and use the new recording. Audio prepared with the old recording is no longer used.`]),
    ]),
    field(h, "Voice name", h.input([h.Class(FIELD), h.Value(model.name), h.Maxlength(100), h.OnInput((value) => Message.ChangedName({ name: value }))])),
    h.submodel({ slotId: "script", model: model.script, view: scriptView, toParentMessage: (message) => Message.GotScriptMessage({ message }) }),
    recorder(h, { mic: model.mic, disabled: saving, error: model.micError, onRecord: Message.ClickedRecord(), onStop: Message.ClickedStopRecording() }),
    field(h, "New reference audio", h.input([h.Class(FIELD), h.Type("file"), h.Accept("audio/*"), h.Disabled(saving), h.OnFileChange((files) => Message.ChoseFile({ file: Option.fromNullishOr(files[0]) }))])),
    ...Option.match(model.chosen, {
      onNone: () => [],
      onSome: ({ id, file }) => [
        h.p([h.Class("text-sm text-fg2")], [file.name]),
        h.keyed("audio")(`preview-${id}`, [h.Class("w-full"), h.Controls(true), h.AriaLabel("Recording preview"), h.OnMount(PreviewRecording({ file }))], []),
      ],
    }),
    field(h, "Words spoken in the sample (optional)", h.textarea([
      h.Class(FIELD), h.Rows(3), h.Value(model.reference), h.Placeholder("Leave blank to transcribe automatically."),
      h.OnInput((reference) => Message.ChangedReference({ reference })),
    ])),
    ...(fromPassage(model) ? [h.p([h.Class("-mt-3 text-sm text-fg2")], ["Filled in from the passage you read. Edit it if you strayed from the script."])] : []),
    h.div([h.Class("flex flex-wrap items-center gap-3")], [
      button(h, { variant: "primary", disabled: saved || Option.isNone(model.chosen) || !model.name.trim(), loading: saving, onClick: Message.ClickedSave() }, [saved ? "Saved" : "Replace recording"]),
      backToVoices(h, saved ? `Back to ${name} in Voices` : "Cancel"),
    ]),
    h.p([h.Role("status"), h.Class("text-sm text-fg2")], [model.status]),
    ...errorNotice(h, model.error),
  ]);
};

/** The whole tool, as Studio's frame embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const { loading } = model;
  if (loading._tag === "Failed") {
    return h.div([h.Class(`${PANEL} flex flex-col gap-3`)], [h.h2([h.Class("font-serif text-xl")], ["Re-record a voice"]), ...errorNotice(h, loading.error), backToVoices(h, "Back to Voices")]);
  }
  if (loading._tag === "Loading") return h.div([h.Class(PANEL)], [h.p([h.Role("status"), h.Class("text-sm text-fg2")], ["Loading voice…"])]);
  const { profile } = loading;
  if (profile.kind !== "clone") {
    return h.div([h.Class(`${PANEL} flex flex-col gap-3`)], [
      h.h2([h.Class("font-serif text-xl")], [`Re-record ${profile.name}`]),
      h.p([h.Class("text-sm text-fg2")], [`${profile.name} is a designed voice: it comes from a description, not a recording, so there is nothing to re-record.`]),
      backToVoices(h, "Back to Voices"),
    ]);
  }
  return form(model, h, profile.name);
});
