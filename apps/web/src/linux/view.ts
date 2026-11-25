/**
 * VIEW: the Linux page, a pure function of the Model. Markup and classes are the React page's
 * (routes/Linux.tsx before the move).
 */
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { Mic, Play, SkipBack, SkipForward, type IconNode } from "lucide";
import { fmtTime } from "@readaloud/ui/format";
import { HYPR_BINDS } from "../data/shortcuts";
import { cn, icon } from "../view/kit";
import { Message, type Model } from "./model";

type H = HtmlBuilder<Message>;

/** packages/ui's filled play and pause glyphs (PlayPauseIcon), without the morph between them. */
const PLAY_FILLED: IconNode = [["path", { d: "M8 5.5v13c0 .8.9 1.3 1.6.9l10-6.5c.6-.4.6-1.4 0-1.8l-10-6.5C8.9 4.2 8 4.7 8 5.5z", fill: "currentColor", stroke: "none" }]];
const PAUSE_FILLED: IconNode = [
  ["rect", { x: 6, y: 5, width: 4, height: 14, rx: 1, fill: "currentColor", stroke: "none" }],
  ["rect", { x: 14, y: 5, width: 4, height: 14, rx: 1, fill: "currentColor", stroke: "none" }],
];

const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);
const formatSpeed = (v: number) => `${Number(v.toFixed(2))}×`;

const sectionLabel = (h: H, text: string): Html => h.div([h.Class("text-[12px] uppercase tracking-[.08em] text-fg2")], [text]);
const kbd = (h: H, key: string): Html => h.kbd([h.Class("rounded-[6px] border border-line bg-bg3 px-[7px] py-[3px] font-mono text-[12px] tabular-nums")], [key]);
const act = (action: "toggle" | "stop" | "prev" | "next") => Message.ClickedPlayer({ action });

const waybar = (model: Model, h: H): Html => {
  const { hasDoc, playing, current } = model.playback;
  const elapsed = fmtTime(model.playback.elapsed);
  const clock = model.now
    ? `${new Date(model.now).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}  ${new Date(model.now).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
    : "";
  return h.div([h.Class("flex flex-col gap-2.5")], [
    sectionLabel(h, "Waybar module"),
    h.div([h.Class("flex h-[34px] items-center gap-3.5 rounded-control border border-line bg-bg2 px-3 font-mono text-[12px]")], [
      h.div([h.Class("flex gap-2.5 text-fg2"), h.AriaHidden(true)], [h.span([h.Class("text-accent")], ["1"]), h.span([], ["2"]), h.span([], ["3"]), h.span([], ["4"]), h.span([], ["5"])]),
      h.span([h.Class("flex-1")], []),
      h.span([h.Class("hidden text-fg2 sm:inline")], [clock]),
      h.span([h.Class("flex-1")], []),
      h.button([
        h.Type("button"), h.OnClick(act("toggle")), h.DataAttribute("waybar-module", ""), h.Title("Click: toggle · Scroll: speed"),
        h.AriaLabel(`ReadAloud: ${!hasDoc ? "idle" : playing ? `speaking, ${elapsed}` : "paused"}`),
        h.Class(cn("inline-flex h-6 items-center gap-1.5 rounded-[4px] border-0 px-2 font-mono text-[12px] tabular-nums transition-colors duration-base", playing ? "bg-hl text-accent" : "bg-transparent text-fg2")),
      ], [
        icon(h, playing ? Mic : Play, 14, { strokeWidth: 1.5 }),
        h.span([], [!hasDoc ? "idle" : playing ? elapsed : "paused"]),
      ]),
      h.span([h.Class("text-fg2"), h.AriaHidden(true)], ["󰕾 42%"]),
      h.span([h.Class("text-fg2"), h.AriaHidden(true)], ["󰁹 87%"]),
    ]),
    h.div([h.Class("max-w-[360px] self-end rounded-control border border-line bg-bg3 px-2.5 py-2 text-[12px] leading-[1.4] text-fg animate-rise sm:mr-[120px]")], [
      h.span([h.Class("font-mono text-[11px]")], ["tooltip · "]),
      trunc(current, 90),
    ]),
  ]);
};

const notification = (model: Model, h: H): Html => {
  const { hasDoc, playing, current, percent } = model.playback;
  return h.div([h.Class("flex flex-col gap-2.5")], [
    sectionLabel(h, "Notification · mako"),
    h.div([h.Class("flex flex-col gap-2.5 rounded-panel border border-line bg-bg2 px-4 py-3.5 shadow-overlay"), h.Role("group"), h.AriaLabel("mako notification")], [
      h.div([h.Class("flex items-center gap-2 text-[12px] text-fg2")], [
        h.span([h.Class("inline-block size-3.5 rounded-[4px] bg-accent"), h.AriaHidden(true)], []),
        "ReadAloud",
        h.span([h.Class("flex-1")], []),
        playing ? "now · speaking" : hasDoc ? "paused" : "idle",
      ]),
      h.div([h.Class("text-[14px] font-semibold")], ["ReadAloud"]),
      h.div([h.Class("font-serif text-[14px] leading-[1.5] text-fg2")], [trunc(current, 80)]),
      h.div([h.Class("h-[2px] overflow-hidden rounded-[2px] bg-bg3")], [
        h.div([h.Class("h-full bg-accent transition-[width] duration-100 ease-linear"), h.Style({ width: `${percent}%` })], []),
      ]),
      h.div([h.Class("flex gap-2")], [
        h.button([h.Type("button"), h.OnClick(act("toggle")), h.Class("h-[30px] rounded-[6px] border border-line bg-bg3 px-3 text-[12px] hover:border-fg3")], [playing ? "Pause" : "Resume"]),
        h.button([h.Type("button"), h.OnClick(act("stop")), h.Class("h-[30px] rounded-[6px] border border-line bg-transparent px-3 text-[12px] hover:border-fg3")], ["Stop"]),
      ]),
    ]),
    h.div([h.Class("text-[12px] text-fg2")], ["Progress updates replace the notification in place; it never stacks."]),
  ]);
};

const miniWindow = (model: Model, h: H): Html => {
  const { playing, current, previous, highlight, speed } = model.playback;
  return h.div([h.Class("flex flex-col gap-2.5")], [
    sectionLabel(h, "Mini-window · Tauri/GTK"),
    h.div([h.Class("flex min-h-[220px] flex-col gap-3.5 rounded-[14px] border border-line bg-bg px-[22px] pb-3.5 pt-[22px] shadow-overlay")], [
      h.div([h.Class("flex-1 font-serif text-[17px] leading-[1.55]")], [
        h.span([h.Class("text-fg3")], [`${previous.length > 70 ? "…" + previous.slice(-70) : previous} `]),
        h.span([h.Class(highlight === "underline"
          ? "underline decoration-accent underline-offset-[5px]"
          : "-mx-1 -my-0.5 rounded-[6px] bg-hl px-1 py-0.5 [-webkit-box-decoration-break:clone] [box-decoration-break:clone]")], [current]),
      ]),
      h.div([h.Class("flex items-center gap-1.5 self-start rounded-pill border border-line bg-bg2 p-1.5")], [
        h.button([h.Type("button"), h.OnClick(act("prev")), h.AriaLabel("Previous sentence"), h.Class("grid size-8 place-items-center rounded-full border-0 bg-transparent text-fg2 hover:text-fg")], [icon(h, SkipBack, 16, { strokeWidth: 1.5 })]),
        h.button([h.Type("button"), h.OnClick(act("toggle")), h.AriaLabel(playing ? "Pause" : "Play"), h.Class("grid size-[34px] place-items-center rounded-full border-0 bg-accent text-accent-fg")], [icon(h, playing ? PAUSE_FILLED : PLAY_FILLED, 16, { className: "block" })]),
        h.button([h.Type("button"), h.OnClick(act("next")), h.AriaLabel("Next sentence"), h.Class("grid size-8 place-items-center rounded-full border-0 bg-transparent text-fg2 hover:text-fg")], [icon(h, SkipForward, 16, { strokeWidth: 1.5 })]),
        h.span([h.Class("px-2 font-mono text-[11px] tabular-nums text-fg2")], [`${fmtTime(model.playback.elapsed)} · ${formatSpeed(speed)}`]),
      ]),
    ]),
    h.div([h.Class("text-[12px] text-fg2")], ["Borderless, floating. Colors read from ", h.code([h.Class("font-mono")], ["~/.config/omarchy/current/theme"]), "."]),
  ]);
};

/** The whole page, as the shell embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const { hasDoc, localVoice } = model.playback;
  return h.section([h.DataAttribute("screen", "linux"), h.Class("min-h-0 flex-1 overflow-y-auto px-5 pt-3 sm:px-10 sm:pt-10 animate-fadein"), h.Style({ "padding-bottom": `${hasDoc ? 160 : 64}px` })], [
    h.div([h.Class("mx-auto flex max-w-[960px] flex-col gap-7")], [
      h.div([h.Class("flex flex-col gap-1.5")], [
        h.h1([h.Class("m-0 font-serif text-[26px] font-medium")], ["Linux client · Omarchy surfaces"]),
        h.div([h.Class("text-fg2")], ["Live mockups bound to the current document. Everything below works without a mouse."]),
      ]),
      waybar(model, h),
      h.div([h.Class("grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] items-start gap-6")], [notification(model, h), miniWindow(model, h)]),
      h.div([h.Class("flex flex-col gap-2.5")], [
        sectionLabel(h, "Hyprland binds"),
        h.div([h.Class("grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-8 gap-y-1")], HYPR_BINDS.map(([what, key]) =>
          h.keyed("div")(what, [h.Class("flex items-center justify-between border-b border-line py-2")], [h.span([h.Class("text-fg2")], [what]), kbd(h, key)]))),
        h.div([h.Class("mt-1.5 inline-flex items-center gap-2 self-start rounded-pill border border-line bg-bg2 px-2.5 py-1.5 text-[12px] text-fg2"), h.Role("status")], [
          h.span([h.Class(cn("size-2 rounded-full", localVoice ? "bg-danger" : "bg-fg3")), h.AriaHidden(true)], []),
          localVoice ? "API unreachable → fell back to Piper, showing “local voice”" : "API unreachable → falls back to Piper and shows “local voice”",
        ]),
      ]),
    ]),
  ]);
});
