/**
 * packages/ui's voice pieces for Foldkit views, generic in the screen's Message: a voice's name
 * in its service's colour, the service badge, and the voice tile the catalogues are made of.
 */
import type { Attribute, ChildAttribute, Html, HtmlBuilder } from "foldkit/html";
import { AudioLines, Play } from "lucide";
import { VOICE_SERVICES, voiceServiceColor, voiceServiceTextColor, type VoiceSource } from "@readaloud/tokens";
import type { PortraitVoice } from "@readaloud/ui/portraits";
import { cn, icon } from "./kit";
import { voiceAvatar } from "./voicePortrait";

/** packages/ui's VoiceServiceName: the name in its service's colour, the service named for screen readers. */
export const voiceServiceName = <M>(h: HtmlBuilder<M>, source: VoiceSource, name: string): Html => {
  const service = VOICE_SERVICES[source];
  return h.span([h.DataAttribute("voice-source", source), h.Title(`${service.title} · ${service.description}`), h.Class("font-medium"), h.Style({ color: voiceServiceTextColor(source) })], [
    name, h.span([h.Class("sr-only")], [` ${service.title}`]),
  ]);
};

/** packages/ui's VoiceSourceBadge. */
export const voiceSourceBadge = <M>(h: HtmlBuilder<M>, source: VoiceSource): Html => {
  const service = VOICE_SERVICES[source];
  const color = voiceServiceColor(source);
  return h.span([
    h.DataAttribute("voice-source", source), h.Title(service.description),
    h.Class("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border px-2 py-0.5 text-[11px] font-medium text-fg"),
    h.Style({ background: `color-mix(in oklab, ${color} 14%, var(--bg2))`, "border-color": `color-mix(in oklab, ${color} 40%, var(--line))` }),
  ], [
    h.span([h.AriaHidden(true), h.Class("size-1.5 shrink-0 rounded-full"), h.Style({ background: source === "Browser" ? "var(--fg2)" : color })], []),
    service.title,
  ]);
};

export interface TilePreview<M> {
  label: string;
  /** Leave out where the portrait is not a toggle. */
  state?: "idle" | "generating" | "playing";
  onClick: M;
}

const PORTRAIT = 72;

/** packages/ui's VoiceTile: portrait ringed in its service colour, name in that colour, service pill. */
export function voiceTile<M>(h: HtmlBuilder<M>, { voice, image, source, article, selected, preview, corner, attrs = [] }: {
  voice: PortraitVoice; image?: string | null; source?: VoiceSource; article?: boolean; selected?: boolean;
  preview?: TilePreview<M>; corner?: ReadonlyArray<Html>; attrs?: ReadonlyArray<Attribute<M> | ChildAttribute>;
}, children: ReadonlyArray<Html | string>): Html {
  const state = preview?.state ?? "idle";
  const ring = source && VOICE_SERVICES[source].hue !== null ? voiceServiceColor(source) : "var(--fg2)";
  const tag = article ? h.article : h.div;
  const name = voice.name;
  return tag([
    h.Class(cn("relative flex min-w-0 flex-col items-center gap-2 rounded-card border px-3 pb-3 pt-4 text-center", !selected && "border-transparent")),
    ...(selected ? [h.Style({ "border-color": ring, "box-shadow": `inset 0 0 0 1px ${ring}` })] : []),
    ...attrs,
  ], [
    ...(corner?.length ? [h.div([h.Class("absolute right-1 top-1 flex flex-col")], corner)] : []),
    preview
      ? h.button([
        h.Type("button"), h.OnClick(preview.onClick), h.AriaLabel(preview.label), h.Title(preview.label),
        ...(preview.state === undefined ? [] : [h.AriaPressed(String(state !== "idle"))]),
        ...(state === "generating" ? [h.AriaBusy(true)] : []),
        h.Class("group relative shrink-0 rounded-full border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"),
      ], [
        voiceAvatar(h, voice, { size: PORTRAIT, image }),
        h.span([
          h.AriaHidden(true),
          h.Class(cn("absolute -bottom-0.5 -right-0.5 grid size-7 place-items-center rounded-full border transition-colors duration-fast", state === "playing" ? "border-accent bg-accent text-accent-fg" : "border-line bg-bg text-fg group-hover:bg-bg3")),
        ], [
          state === "generating"
            ? h.span([h.Class("inline-block size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent motion-reduce:animate-none")], [])
            : icon(h, state === "playing" ? AudioLines : Play, 14, { className: "block" }),
        ]),
      ])
      : voiceAvatar(h, voice, { size: PORTRAIT, image }),
    (article ? h.h3 : h.div)([h.Class("m-0 max-w-full text-balance text-[16px] font-medium leading-snug [overflow-wrap:anywhere]")], [source ? voiceServiceName(h, source, name) : name]),
    ...(source ? [h.span([h.AriaLabel(`Voice source: ${source}`)], [voiceSourceBadge(h, source)])] : []),
    ...children,
  ]);
}
