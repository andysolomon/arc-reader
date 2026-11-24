/** The pieces every screen is built from: icons, round buttons, meters, segments and the sheet. */
import { Effect } from "effect";
import { Mount } from "foldkit";
import type { Attribute, ChildAttribute, Html, HtmlBuilder } from "foldkit/html";
import type { IconNode } from "lucide";
import { X } from "lucide";
import { Message } from "../model";

export type H = HtmlBuilder<Message>;
export type Attr = Attribute<Message> | ChildAttribute;
type Children = ReadonlyArray<Html | string>;

type Element = (attributes: ReadonlyArray<Attr>, children?: Children) => Html;

/** A Lucide icon, 24 units square, drawn in the text colour. It is decoration: the control it sits in has the words. */
export function icon(h: H, node: IconNode, size: number, { className, fill = "none" }: { className?: string; fill?: string } = {}): Html {
  const elements = h as unknown as Record<string, Element>;
  return h.svg(
    [
      h.Xmlns("http://www.w3.org/2000/svg"), h.Width(String(size)), h.Height(String(size)), h.ViewBox("0 0 24 24"),
      h.Fill(fill), h.Stroke("currentColor"), h.StrokeWidth("2"), h.StrokeLinecap("round"), h.StrokeLinejoin("round"),
      h.AriaHidden(true), ...(className ? [h.Class(className)] : []),
    ],
    node.map(([tag, attributes]) => elements[tag]!(Object.entries(attributes).map(([key, value]) => h.Attribute(key, String(value))))),
  );
}

/** Cadence's mark: four bars of a voice. */
export const logo = (h: H, size = 28): Html =>
  h.svg([h.Width(String(size)), h.Height(String(size)), h.ViewBox("0 0 512 512"), h.AriaHidden(true)], [
    h.rect([h.Width("512"), h.Height("512"), h.Rx("112"), h.Fill("var(--accent)")]),
    h.g([h.Fill("#fff")], [
      h.rect([h.X("116"), h.Y("216"), h.Width("40"), h.Height("80"), h.Rx("20")]),
      h.rect([h.X("196"), h.Y("136"), h.Width("40"), h.Height("240"), h.Rx("20")]),
      h.rect([h.X("276"), h.Y("176"), h.Width("40"), h.Height("160"), h.Rx("20")]),
      h.rect([h.X("356"), h.Y("226"), h.Width("40"), h.Height("60"), h.Rx("20")]),
    ]),
  ]);

/** A round 36-point button holding one icon. */
export const roundButton = (h: H, { label, message, pressed }: { label: string; message: Message; pressed?: boolean }, children: Children): Html =>
  h.button([h.Type("button"), h.Class("round"), h.AriaLabel(label), ...(pressed === undefined ? [] : [h.AriaPressed(String(pressed))]), h.OnClick(message)], children);

export const closeButton = (h: H, message: Message, label = "Close"): Html => roundButton(h, { label, message }, [icon(h, X, 18)]);

/** Small bars, `value` of them filled. */
export const meter = (h: H, { value, of, label }: { value: number; of: number; label: string }): Html =>
  h.span([h.Role("img"), h.AriaLabel(label), h.Class("meter")], Array.from({ length: of }, (_, i) => h.span(i < value ? [h.Class("on")] : [])));

/** One choice among a few, as a row of segments. */
export function segmented<T extends string>(h: H, { label, role, value, options, onChange }: {
  label: string; role: "radiogroup" | "tablist"; value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (id: T) => Message;
}): Html {
  const tabs = role === "tablist";
  return h.div(
    [h.Role(role), h.AriaLabel(label), h.Class("segmented"), h.Style({ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` })],
    options.map((o) =>
      h.keyed("button")(o.id, [
        h.Type("button"), h.Class("segment"), h.Role(tabs ? "tab" : "radio"),
        tabs ? h.AriaSelected(o.id === value) : h.AriaChecked(o.id === value),
        h.OnClick(onChange(o.id)),
      ], [o.label])),
  );
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * What a sheet does to the page while it is open: it takes the focus and gives it back, stops
 * the page behind it scrolling, and keeps Tab inside it. It runs on the dimmed layer around the
 * sheet. Closing on Escape or a press outside is a Subscription (subscriptions.ts), since those
 * are Messages that arrive later.
 */
export const HoldSheet = Mount.define("HoldSheet", {
  messages: [Message.CompletedHoldSheet],
  execute: ({ element }) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const sheet = element.querySelector<HTMLElement>(".sheet");
          const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          sheet?.focus();
          const overflow = document.documentElement.style.overflow;
          document.documentElement.style.overflow = "hidden";
          const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Tab" || !sheet) return;
            const items = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)];
            const first = items[0], last = items[items.length - 1];
            if (!first || !last) { e.preventDefault(); return; }
            const active = document.activeElement;
            if (e.shiftKey && (active === first || active === sheet)) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
          };
          document.addEventListener("keydown", onKey);
          return () => {
            document.removeEventListener("keydown", onKey);
            document.documentElement.style.overflow = overflow;
            before?.focus();
          };
        }),
        (restore) => Effect.sync(restore),
      );
      return Message.CompletedHoldSheet();
    }),
});

/** A sheet that rises from the bottom over a dimmed page (a centred dialog on wider screens). */
export const sheet = (h: H, label: string, children: Children): Html =>
  h.keyed("div")(`sheet:${label}`, [h.Class("scrim"), h.OnMount(HoldSheet())], [
    h.section([h.Role("dialog"), h.AriaModal(true), h.AriaLabel(label), h.Tabindex(-1), h.Class("sheet")], [
      h.span([h.Class("sheet-grip"), h.AriaHidden(true)]),
      ...children,
    ]),
  ]);

/** Children that are only there sometimes. */
export const when = (condition: unknown, ...children: Children): Children => (condition ? children : []);
