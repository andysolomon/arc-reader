/** The small pieces of the Practice screen: the title row, chips, the level controls, the passage card and the meters. */
import type { Html } from "foldkit/html";
import { Check, ChevronDown, ChevronLeft, Flame } from "lucide";
import { BANDS, bandInfo, type Band } from "@readaloud/practice/bands";
import { MARK_TEXT, type Marked } from "@readaloud/practice/marks";
import { Message, type Passage, type PracticeWord } from "../model";
import { FocusChecked, cn, icon, iconButton, when, type Children, type H } from "./ui";

/** Each mark differs in shape as well as colour, so it reads without colour too. */
export const MARK: Record<Marked, { className: string; tint: string; label: string; key: string }> = {
  mispronounced: { ...MARK_TEXT.mispronounced, className: "rounded-[4px] bg-hl px-[3px] -mx-[3px] text-accent", tint: "var(--accent)" },
  substituted: { ...MARK_TEXT.substituted, className: "text-verdict-swap underline decoration-2 underline-offset-[5px]", tint: "var(--verdict-swap)" },
  skipped: { ...MARK_TEXT.skipped, className: "text-fg2 line-through", tint: "var(--fg2)" },
  unsure: { ...MARK_TEXT.unsure, className: "underline decoration-dotted decoration-2 decoration-fg2 underline-offset-[5px]", tint: "var(--fg2)" },
};

/** A word's label colour, from its tone. */
export const LABEL_CLASS: Record<PracticeWord["tone"], string> = { warm: "text-accent", accent: "text-verdict-swap", plain: "text-fg2" };

/** The tapped word's background while its popover is open: its verdict colour at 20%. */
export const openTint = (v: Marked) => `color-mix(in srgb, ${MARK[v].tint} 20%, transparent)`;

/** The page title with one chip on the right, and Back to Practice's start when `back` is set. */
export const titleRow = (h: H, chip: Html, back: boolean): Html =>
  h.header([h.Class("flex items-center justify-between gap-3")], [
    h.div([h.Class("flex min-w-0 items-center gap-1")], [
      ...when(back, iconButton(h, { label: "Back to Practice home", size: 36, className: "-ml-2 rounded-control text-fg2 hover:bg-bg3 hover:text-fg", onClick: Message.ClickedBack() }, [icon(h, ChevronLeft, 22)])),
      h.h1([h.Class("m-0 font-serif text-[26px] font-medium")], ["Practice"]),
    ]),
    chip,
  ]);

export const streakChip = (h: H, days: number): Html =>
  days
    ? h.span([h.Class("inline-flex h-[30px] items-center gap-1.5 rounded-pill border border-line bg-bg2 pl-[9px] pr-3 text-[13px]")], [icon(h, Flame, 15, { className: "text-accent" }), `${days}-day streak`])
    : h.empty;

/** The level as plain text, while a take is checked or words are practised. */
export const levelChip = (h: H, band: Band): Html =>
  h.span([h.Class("inline-flex h-[34px] items-center rounded-pill border border-line bg-bg2 px-3.5 text-[13px]")], [bandInfo(band).title]);

/** One of the menu's choices, as IconMenu.tsx draws it. */
const MENU_ITEM = "flex min-h-10 w-full shrink-0 items-center gap-2 rounded-control border-0 bg-transparent px-2 py-1.5 text-left text-[14px] text-fg hover:bg-bg3 focus-visible:bg-bg3 disabled:opacity-50";

/** The level as a pill that opens the levels beneath it; choosing another one starts a passage at that level. */
export function levelMenu(h: H, band: Band, open: boolean): Html {
  const title = bandInfo(band).title;
  return h.div([h.Class("relative")], [
    h.button([
      h.Type("button"), h.OnClick(Message.ClickedLevelMenu()), h.AriaHasPopup("menu"), h.AriaExpanded(open), h.AriaLabel(`Level: ${title}. Change level`),
      h.Class(cn("inline-flex h-[34px] items-center gap-1 rounded-pill border border-line bg-bg2 pl-3.5 pr-2.5 text-[13px] hover:bg-bg3", open && "bg-bg3")),
    ], [title, icon(h, ChevronDown, 14, { className: cn("text-fg2 transition-transform duration-fast", open && "rotate-180") })]),
    ...when(open, h.keyed("div")("level-menu", [
      h.DataAttribute("popover", ""), h.OnMount(FocusChecked()),
      h.Class("absolute z-20 rounded-panel border border-line bg-bg2 shadow-overlay animate-rise right-0 z-30 w-[260px] max-w-[calc(100vw-24px)] p-1.5"),
      h.Style({ top: "40px" }),
    ], [
      h.div([h.Role("menu"), h.AriaLabel("Level"), h.Class("flex flex-col")], BANDS.map((b) =>
        h.keyed("button")(b.id, [
          h.Type("button"), h.Role("menuitemradio"), h.AriaChecked(b.id === band), h.OnClick(Message.PickedLevelFromMenu({ band: b.id })),
          h.Class(cn(MENU_ITEM, b.id === band && "font-medium")),
        ], [
          h.span([h.AriaHidden(true), h.Class("grid w-4 shrink-0 place-items-center text-accent")], when(b.id === band, icon(h, Check, 15, { strokeWidth: 2.25 }))),
          h.span([h.Class("min-w-0 flex-1 truncate")], [`${b.title} `, h.span([h.Class("font-normal text-fg2")], [`· ${b.min}–${b.max} words`])]),
        ]))),
    ])),
  ]);
}

export const levelPicker = (h: H, band: Band): Html =>
  h.div([h.Role("radiogroup"), h.AriaLabel("Level"), h.Class("grid grid-cols-2 gap-2.5 sm:grid-cols-4")], BANDS.map((b) => {
    const selected = b.id === band;
    return h.keyed("button")(b.id, [
      h.Type("button"), h.Role("radio"), h.AriaChecked(selected), h.OnClick(Message.PickedBand({ band: b.id })),
      h.Class(cn("flex h-[60px] flex-col justify-center rounded-panel border bg-bg2 px-3.5 text-left transition-colors duration-fast", selected ? "border-accent" : "border-line hover:bg-bg3")),
    ], [h.span([h.Class("text-[15px] leading-tight")], [b.title]), h.span([h.Class("text-[12px] text-fg2")], [`${b.min}–${b.max} words`])]);
  }));

/** The passage card: a head row, the passage, a footer, and where the passage is from. */
export const passageCard = (h: H, { head, action, passage, footer }: { head: string; action?: Html; passage: Passage | null; footer?: Html }, children: Children): Html =>
  h.section([h.AriaLabel("Passage"), h.Class("flex flex-col gap-3 rounded-control bg-bg3 p-4")], [
    h.div([h.Class("flex min-h-[34px] flex-wrap items-center justify-between gap-2")], [h.h2([h.Class("m-0 text-sm font-normal text-fg2")], [head]), ...when(action, action ?? h.empty)]),
    ...children,
    ...when(footer, footer ?? h.empty),
    ...when(passage, passage ? attribution(h, passage) : h.empty),
  ]);

const attribution = (h: H, passage: Passage): Html =>
  h.p([h.Class("m-0 text-xs text-fg2")], [
    passage.source === "npr" ? "From NPR · " : "Public domain · ",
    h.a([h.Class("underline"), h.Href(passage.url), h.Target("_blank"), h.Rel("noreferrer")], [passage.title]),
  ]);

/** Filled segments for a level: phrasing (of 4) or expression (of 3). */
export const meter = (h: H, value: number, of: number): Html =>
  h.span([h.Role("img"), h.AriaLabel(`${value} of ${of}`), h.Class("flex shrink-0 gap-1")],
    Array.from({ length: of }, (_, i) => h.span([h.Class(cn("h-1.5 w-4 rounded-[3px]", i < value ? "bg-accent" : "bg-line"))])));

const PACE_LABEL = ["much too slow", "a little slow", "steady", "a little fast", "much too fast"];
export const paceDots = (h: H, pace: number): Html =>
  h.span([h.Role("img"), h.AriaLabel(`Pace: ${PACE_LABEL[pace - 1] ?? "steady"}`), h.Class("flex shrink-0 items-center gap-1.5")],
    Array.from({ length: 5 }, (_, i) => h.span([h.Class(cn("rounded-full", i === pace - 1 ? "size-3 bg-accent" : "size-1.5 bg-line"))])));
