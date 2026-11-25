/**
 * VIEW: the Studio frame, a pure function of the Model and the page it is on. Markup and classes
 * are the React screen's (routes/Studio.tsx before the move), so it looks the same. The selected
 * tool is still React: the frame leaves an empty slot for it (shell/islands.ts).
 */
import { Effect, Option } from "effect";
import { Mount } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { CircleAlert, CircleCheck, LoaderCircle } from "lucide";
import { VOICE_SERVICES, voiceServiceColor } from "@readaloud/tokens";
import { lend } from "../shell/islands";
import { cn, icon } from "../view/kit";
import { Message, type Check, type Model } from "./model";
import { TOOLS, toolOf } from "./tools";
import { view as dubView } from "./dub/view";
import { view as rerecordView } from "./rerecord/view";
import { view as termsView } from "./terms/view";
import { view as transcribeView } from "./transcribe/view";
import { view as workshopView } from "./workshop/view";

export { toolOf } from "./tools";

type H = HtmlBuilder<Message>;

/** Lend the tool's slot to React for as long as the frame shows it. */
export const ToolSlot = Mount.define("ToolSlot", {
  messages: [Message.MountedToolSlot],
  execute: ({ element }) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(Effect.sync(() => lend("studio-tool", element as HTMLElement)), (giveBack) => Effect.sync(giveBack));
      return Message.MountedToolSlot();
    }),
});

const STUDIO = VOICE_SERVICES.VoiceStudio;
const STUDIO_COLOR = voiceServiceColor("VoiceStudio");

/** packages/ui's VoiceSourceBadge for VoiceStudio. */
const badge = (h: H): Html =>
  h.span([
    h.DataAttribute("voice-source", "VoiceStudio"), h.Title(STUDIO.description),
    h.Class("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border px-2 py-0.5 text-[11px] font-medium text-fg"),
    h.Style({ background: `color-mix(in oklab, ${STUDIO_COLOR} 14%, var(--bg2))`, "border-color": `color-mix(in oklab, ${STUDIO_COLOR} 40%, var(--line))` }),
  ], [
    h.span([h.AriaHidden(true), h.Class("size-1.5 shrink-0 rounded-full"), h.Style({ background: STUDIO_COLOR })], []),
    STUDIO.title,
  ]);

const chip = (h: H, check: Check): Html =>
  h.keyed("span")(check.label, [h.Class("inline-flex items-center gap-1.5 rounded-pill border border-line bg-bg2 px-2.5 py-1")], [
    h.span([h.AriaHidden(true), h.Class("size-1.5 shrink-0 rounded-full"), h.Style({ background: check.ok ? STUDIO_COLOR : "var(--danger)" })], []),
    h.span([h.Class("text-fg")], [check.label]),
    check.value,
  ]);

const TAB = "inline-flex h-[34px] shrink-0 items-center rounded-pill border px-3.5 text-[13px]";

/** The whole frame, as the shell embeds it with `h.submodel`; `pathname` says which tool is open. */
export const view = defineView<Model, Message, { readonly pathname: string }>((model, { pathname }, h): Html => {
  const { readiness, touch } = model;
  const checks = readiness._tag === "Ready" ? readiness.checks : [];
  const error = readiness._tag === "Unavailable" ? readiness.error : "";
  const checking = readiness._tag === "Checking";
  const problems = checks.filter((check) => !check.ok);
  // Readiness is the status icon's to show; what is missing is spelled out.
  const summary = checking ? "Checking VoiceStudio…" : error ? "VoiceStudio is unavailable." : checks.map((check) => `${check.label} ${check.value}`).join(" · ");
  const iconSize = touch ? 20 : 18;
  const selected = toolOf(pathname);
  return h.section([h.DataAttribute("screen", "studio"), h.Class("min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-40 sm:px-10 sm:pt-10 animate-fadein")], [
    h.div([h.Class("mx-auto flex max-w-[960px] flex-col gap-4")], [
      h.keyed("header")("header", [h.Class("flex items-center gap-3")], [
        h.h1([h.Class("m-0 font-serif text-[26px] font-medium")], ["Studio"]),
        badge(h),
        h.button([
          h.Type("button"), h.AriaLabel("Refresh VoiceStudio status"), h.Title(`${summary}\nRefresh status`), h.Disabled(checking),
          h.Class(cn(
            "relative grid place-items-center border-0 transition-colors duration-fast rounded-control bg-transparent text-fg2 hover:bg-bg3 hover:text-fg disabled:opacity-50 disabled:pointer-events-none",
            "-mr-2 ml-auto sm:mr-0", (error || problems.length > 0) && "text-danger",
          )),
          h.Style({ width: `${touch ? 44 : 36}px`, height: `${touch ? 44 : 36}px` }),
          h.OnClick(Message.ClickedRefresh()),
        ], [
          checking ? icon(h, LoaderCircle, iconSize, { strokeWidth: 1.5, className: "animate-spin motion-reduce:animate-none" })
            : error || problems.length ? icon(h, CircleAlert, iconSize, { strokeWidth: 1.5 }) : icon(h, CircleCheck, iconSize, { strokeWidth: 1.5 }),
        ]),
      ]),
      h.keyed("p")("readiness", [h.Role("status"), h.AriaLabel("VoiceStudio readiness"), h.Class(cn("m-0 flex flex-wrap items-center gap-2 text-xs text-fg2", !error && !problems.length && "sr-only"))], [
        ...(error ? ["VoiceStudio is unavailable."] : (problems.length ? problems : checks).map((check) => chip(h, check))),
        ...(checking ? ["Checking VoiceStudio…"] : []),
      ]),
      ...(error ? [h.keyed("p")("error", [h.Role("alert"), h.Class("rounded-control border border-line bg-bg3 p-3 text-sm text-danger")], [error])] : []),
      // One row that scrolls sideways on a phone, so the tool's content starts right below it.
      h.keyed("nav")("tools", [h.AriaLabel("Studio tools"), h.Class("-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden")],
        TOOLS.map(([id, label]) => {
          const to = `/studio/${id}`;
          return h.keyed("a")(id, [
            h.Href(to), ...(pathname === to || pathname.startsWith(`${to}/`) ? [h.AriaCurrent("page")] : []),
            h.Class(cn(TAB, selected === id ? "border-fg bg-fg text-bg hover:text-bg" : "border-line bg-bg2 text-fg hover:bg-bg3")),
          ], [label]);
        })),
      h.keyed("div")("terms", [h.Class("contents")], [
        h.submodel({ slotId: "terms", model: model.terms, view: termsView, toParentMessage: (message) => Message.GotTermsMessage({ message }) }),
      ]),
      // The voice gallery is still React's.
      h.keyed("div")("tool", [h.Class("contents"), h.OnMount(ToolSlot())], []),
      ...(Option.isSome(model.rerecord) ? [h.keyed("div")(`rerecord-${model.rerecord.value.id}`, [h.Class("contents")], [
        h.submodel({ slotId: "rerecord", model: model.rerecord.value, view: rerecordView, toParentMessage: (message) => Message.GotRerecordMessage({ message }) }),
      ])] : []),
      ...(Option.isSome(model.workshop) ? [h.keyed("div")(`workshop-${model.workshop.value.mode}`, [h.Class("contents")], [
        h.submodel({ slotId: "workshop", model: model.workshop.value, view: workshopView, toParentMessage: (message) => Message.GotWorkshopMessage({ message }) }),
      ])] : []),
      ...(Option.isSome(model.dub) ? [h.keyed("div")("dub", [h.Class("contents")], [
        h.submodel({ slotId: "dub", model: model.dub.value, view: dubView, toParentMessage: (message) => Message.GotDubMessage({ message }) }),
      ])] : []),
      ...(Option.isSome(model.tool) ? [h.keyed("div")(`transcribe-${model.tool.value.dictate}`, [h.Class("contents")], [
        h.submodel({ slotId: "transcribe", model: model.tool.value, view: transcribeView, toParentMessage: (message) => Message.GotTranscribeMessage({ message }) }),
      ])] : []),
    ]),
  ]);
});
