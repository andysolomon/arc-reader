/**
 * VIEW: Settings → Storage, a pure function of the Model. Markup and classes are the React
 * section's (components/StorageSettings.tsx and AudioExport.tsx's ImportAudio before the move).
 */
import { Effect, Option } from "effect";
import { Mount } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { FolderOpen } from "lucide";
import { button, cn, dialog, holdFocus, icon, progressBar } from "../../view/kit";
import { audioLimitChoices, formatBytes, limitFor, mostFor } from "./limits";
import { Message, type Model, type Opened } from "./model";
import { BACKUP_INPUT_ID, removedFor, shownChoice } from "./update";

type H = HtmlBuilder<Message>;

const plural = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

/** A Storage dialog holds the focus while it is open; the import dialog focuses itself, as before. */
export const HoldStorageDialog = Mount.define("HoldStorageDialog", {
  messages: [Message.CompletedHoldDialog],
  execute: ({ element }) =>
    Effect.gen(function* () {
      const initialFocus = element.querySelector('[role="dialog"][aria-label="Load audio"]') ? "dialog" : "first";
      yield* Effect.acquireRelease(Effect.sync(() => holdFocus(element, { initialFocus })), (restore) => Effect.sync(restore));
      return Message.CompletedHoldDialog();
    }),
});

const row = (h: H, { label, hint, last }: { label: string; hint: string; last?: boolean }, controls: ReadonlyArray<Html>): Html =>
  h.keyed("div")(label, [h.Class(`flex items-center justify-between gap-4 px-4 py-3.5 ${last ? "" : "border-b border-line"}`)], [
    h.div([h.Class("min-w-0")], [h.div([], [label]), h.div([h.Class("text-[13px] text-fg2")], [hint])]),
    h.div([h.Class("flex shrink-0 items-center gap-3")], controls),
  ]);

const amount = (h: H, text: string): Html => h.span([h.Class("font-mono text-[13px] tabular-nums text-fg2")], [text]);

const storageDialog = (h: H, title: string, children: ReadonlyArray<Html>, className?: string): Html =>
  h.keyed("div")(`dialog-${title}`, [h.Class("contents"), h.OnMount(HoldStorageDialog())], [dialog(h, { title, backdrop: "storage-backdrop", className }, children)]);

const importDialog = (model: Model, h: H, opened: Opened): Html => {
  const { file, summary, room, loading, addDocuments } = opened;
  const working = Option.isSome(loading);
  const r = Option.getOrUndefined(room);
  // Audio loaded counts against the amount this device keeps, like audio made here.
  const tooBig = !!r && summary.bytes > r.limit;
  const crowded = !!r && !tooBig && r.used + summary.bytes > r.limit;
  const nothingNew = summary.clips === 0 && summary.documents === 0;
  return storageDialog(h, "Load audio", [
    h.div([h.Class("min-w-0")], [
      h.div([h.Class("truncate text-[15px] text-fg")], [file.title]),
      h.div([h.Class("text-[13px] text-fg2")], [[file.voices.join(", "), plural(file.clips, "passage"), file.createdAt ? `saved ${new Date(file.createdAt).toLocaleDateString()}` : ""].filter(Boolean).join(" · ")]),
    ]),
    h.dl([h.Class("m-0 divide-y divide-line border-y border-line text-[13px]")], [
      h.div([h.Class("flex justify-between gap-3 py-2")], [h.dt([h.Class("text-fg2")], ["New to this device"]), h.dd([h.Class("m-0 tabular-nums text-fg")], [`${plural(summary.clips, "passage")} · ${formatBytes(summary.bytes)}`])]),
      ...(summary.present > 0 ? [h.div([h.Class("flex justify-between gap-3 py-2")], [h.dt([h.Class("text-fg2")], ["Already here"]), h.dd([h.Class("m-0 tabular-nums text-fg")], [plural(summary.present, "passage")])])] : []),
      ...(summary.known > 0 ? [h.div([h.Class("flex justify-between gap-3 py-2")], [h.dt([h.Class("text-fg2")], ["In your library"]), h.dd([h.Class("m-0 tabular-nums text-fg")], [plural(summary.known, "document")])])] : []),
    ]),
    ...(summary.documents > 0 ? [h.label([h.Class("flex cursor-pointer items-start gap-3 text-sm")], [
      h.input([h.Type("checkbox"), h.Class("mt-0.5 size-4 shrink-0 accent-[var(--accent)]"), h.Checked(addDocuments), h.Disabled(working), h.OnClick(Message.ToggledAddDocuments())]),
      h.span([], [
        `Add the ${summary.documents === 1 ? "document" : `${summary.documents} documents`} your library doesn’t have `,
        h.span([h.Class("text-fg2")], [`(${summary.firstTitles.map((t) => `“${t}”`).join(", ")}${summary.documents > 2 ? ", …" : ""})`]),
      ]),
    ])] : []),
    ...(tooBig ? [h.p([h.Class("m-0 text-[13px] text-danger")], [`This is more than the ${formatBytes(r!.limit)} of audio this device keeps. Raise “Keep up to” above it first.`])] : []),
    ...(crowded ? [h.p([h.Class("m-0 text-[13px] text-fg2")], [`To stay under ${formatBytes(r!.limit)}, about ${formatBytes(r!.used + summary.bytes - r!.limit)} of the oldest audio on this device is removed.`])] : []),
    ...(nothingNew ? [h.p([h.Class("m-0 text-[13px] text-fg2")], ["Everything in this file is already on this device."])] : []),
    ...Option.match(loading, {
      onNone: () => [],
      onSome: (l) => [h.div([h.Class("flex flex-col gap-1.5")], [
        progressBar(h, l.total ? l.done / l.total : null, "Loading audio"),
        h.div([h.Class("flex items-center justify-between gap-3 text-[12px] tabular-nums text-fg2")], [
          h.span([], [`${l.done.toLocaleString()} of ${plural(l.total, "passage")}`]),
          button(h, { size: "sm", variant: "ghost", onClick: Message.ClickedStopLoad() }, ["Stop"]),
        ]),
      ])],
    }),
    h.div([h.Class("flex flex-wrap justify-end gap-2")], [
      button(h, { onClick: Message.ClickedCancelLoad(), disabled: working }, ["Cancel"]),
      button(h, { variant: "primary", disabled: working || tooBig || nothingNew || (summary.clips === 0 && !addDocuments), onClick: Message.ClickedLoad() }, ["Load audio"]),
    ]),
  ], "max-h-[calc(100dvh-48px)] overflow-y-auto");
};

/** The section, as the Settings page embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const audio = Option.getOrUndefined(model.audio);
  const { device } = model;
  const passages = audio ? (audio.clips === 1 ? "1 passage" : `${audio.clips.toLocaleString()} passages`) : "";
  const choices = audioLimitChoices(device.allowed);
  const shown = shownChoice(model);
  const most = mostFor(device.allowed);
  const paidNote = model.paid ? ", and paid voices bill for it again" : "";
  return h.div([h.Role("region"), h.AriaLabel("Storage"), h.Class("flex flex-col rounded-panel border border-line bg-bg2")], [
    row(h, { label: "Downloaded audio", hint: !audio ? "Measuring…" : audio.clips ? `${passages} saved to replay and to listen offline.` : "Nothing saved yet." }, [
      ...(audio ? [amount(h, formatBytes(audio.bytes))] : []),
      button(h, { variant: "danger", disabled: !audio?.clips, onClick: Message.ClickedRemove(), className: "bg-bg" }, ["Remove"]),
    ]),
    row(h, { label: "Load audio from a file", hint: "Bring back audio saved with Save audio. It plays here again without being made twice." }, [
      h.input([h.Id(BACKUP_INPUT_ID), h.Type("file"), h.Accept(".zip,application/zip"), h.Class("hidden"), h.AriaHidden(true), h.Tabindex(-1), h.OnFileChange((files) => Message.ChoseBackup({ file: Option.fromNullishOr(files[0]) }))]),
      button(h, { loading: model.reading, leading: icon(h, FolderOpen, 15), onClick: Message.ClickedChooseFile(), className: "bg-bg" }, ["Choose file"]),
    ]),
    h.keyed("div")("limit", [h.Class(`flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${device.used === undefined && device.kept === undefined ? "" : "border-b border-line"}`)], [
      h.div([h.Class("min-w-0")], [
        h.div([], ["Keep up to"]),
        h.div([h.Class("text-[13px] text-fg2")], [`Past this, the oldest audio is removed first.${most ? ` Max is half of what this browser allows: ${formatBytes(most)}.` : ""}`]),
      ]),
      h.div([h.Role("radiogroup"), h.AriaLabel("Downloaded audio to keep"), h.Class("flex gap-1 shrink-0 flex-wrap")], choices.map((choice) => {
        const on = choice === shown;
        return h.keyed("button")(String(choice), [
          h.Type("button"), h.Role("radio"), h.AriaChecked(on), h.OnClick(Message.ClickedChoice({ choice })),
          h.Class(cn("hit-44 h-[30px] min-w-[44px] rounded-[6px] border px-2 text-[12px] tabular-nums transition-colors duration-fast", on ? "border-fg bg-fg text-bg" : "border-line bg-transparent text-fg2 hover:bg-bg3")),
        ], [choice === "max" ? "Max" : `${choice} GB`]);
      })),
    ]),
    ...(device.used !== undefined ? [row(h, {
      label: "Everything on this device",
      hint: `Documents, audio, settings and the app itself.${device.allowed ? ` This browser allows up to ${formatBytes(device.allowed)}.` : ""}`,
      last: device.kept === undefined,
    }, [amount(h, formatBytes(device.used))])] : []),
    ...(device.kept !== undefined ? [row(h, {
      label: "Keep when space runs low",
      hint: device.kept
        ? "The browser won’t clear what ReadAloud saved to free up space."
        : "Until this is on, the browser may clear what ReadAloud saved, including downloaded audio and changes that haven’t synced, when the device runs low on space.",
      last: true,
    }, [device.kept ? amount(h, "On") : button(h, { loading: model.asking, onClick: Message.ClickedKeep(), className: "bg-bg" }, ["Turn on"])])] : []),
    ...(model.dialog._tag === "Shrink" ? [storageDialog(h, `Keep up to ${formatBytes(limitFor(device.allowed, model.dialog.choice))}?`, [
      h.p([h.Class("text-sm text-fg2")], [`The oldest ${formatBytes(removedFor(model, model.dialog.choice))} of downloaded audio is removed from this device to fit. Listening to it again makes or downloads it again${paidNote}.`]),
      h.div([h.Class("flex flex-wrap justify-end gap-2")], [
        button(h, { onClick: Message.DismissedDialog() }, ["Cancel"]),
        button(h, { variant: "danger", onClick: Message.ClickedConfirmShrink() }, ["Remove older audio"]),
      ]),
    ])] : []),
    ...(model.dialog._tag === "ConfirmRemove" ? [storageDialog(h, "Remove downloaded audio?", [
      h.p([h.Class("text-sm text-fg2")], [`${audio ? `${formatBytes(audio.bytes)} of saved audio` : "Saved audio"} is removed from this device. Your documents and your place in each stay. Listening again makes or downloads the audio again${paidNote}.`]),
      h.div([h.Class("flex flex-wrap justify-end gap-2")], [
        button(h, { onClick: Message.DismissedDialog(), disabled: model.removing }, ["Cancel"]),
        button(h, { variant: "danger", loading: model.removing, onClick: Message.ClickedConfirmRemove() }, ["Remove audio"]),
      ]),
    ])] : []),
    ...Option.match(model.opened, { onNone: () => [], onSome: (opened) => [importDialog(model, h, opened)] }),
  ]);
});
