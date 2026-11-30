/**
 * View helpers every Foldkit screen in the app shares, generic in the screen's Message: class
 * names, Lucide icons drawn the way lucide-react drew them, and packages/ui's IconButton.
 */
import type { Attribute, ChildAttribute, Html, HtmlBuilder } from "foldkit/html";
import type { IconNode } from "lucide";

export type Children = ReadonlyArray<Html | string>;

/** clsx for plain strings: falsy parts drop out. */
export const cn = (...parts: ReadonlyArray<string | false | null | undefined | 0>) => parts.filter(Boolean).join(" ");

/** Children that are only there sometimes. */
export const when = (condition: unknown, ...children: Children): Children => (condition ? children : []);

type ElementFn = (attributes: ReadonlyArray<Attribute<unknown> | ChildAttribute>) => Html;

/** A Lucide icon as lucide-react drew it: 24 units square, in the text colour, hidden from screen readers. */
export function icon<M>(h: HtmlBuilder<M>, node: IconNode, size: number, { className, fill = "none", strokeWidth = 2 }: { className?: string; fill?: string; strokeWidth?: number } = {}): Html {
  const elements = h as unknown as Record<string, ElementFn>;
  return h.svg(
    [
      h.Xmlns("http://www.w3.org/2000/svg"), h.Width(String(size)), h.Height(String(size)), h.ViewBox("0 0 24 24"),
      h.Fill(fill), h.Stroke("currentColor"), h.StrokeWidth(String(strokeWidth)), h.StrokeLinecap("round"), h.StrokeLinejoin("round"),
      h.AriaHidden(true), h.Class(cn("lucide", className)),
    ],
    node.map(([tag, attributes]) => elements[tag]!(Object.entries(attributes).map(([key, value]) => h.Attribute(key, String(value))))),
  );
}

/** packages/ui's IconButton. */
export const iconButton = <M>(h: HtmlBuilder<M>, { label, size = 36, className, onClick }: { label: string; size?: number; className?: string; onClick: M }, children: Children): Html =>
  h.button([
    h.Type("button"), h.AriaLabel(label), h.Title(label),
    h.Class(cn("relative grid place-items-center border-0 transition-colors duration-fast rounded-control bg-transparent text-fg2 hover:bg-bg3 hover:text-fg disabled:opacity-50 disabled:pointer-events-none", className)),
    h.Style({ width: `${size}px`, height: `${size}px` }),
    h.OnClick(onClick),
  ], children);

type Variant = "primary" | "secondary" | "ghost" | "danger" | "link";
type Size = "sm" | "md" | "lg" | "xl";

const SIZES: Record<Size, string> = {
  sm: "h-[34px] px-3 text-[13px] gap-1.5",
  md: "h-10 px-4 text-[14px] gap-2",
  lg: "h-[46px] px-4 text-[15px] gap-2",
  xl: "h-[52px] pl-[22px] pr-[10px] text-[16px] gap-3 font-semibold",
};

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg border-0 font-semibold transition-transform duration-fast ease-out hover:-translate-y-px active:scale-[.98] motion-reduce:transform-none",
  secondary: "bg-bg2 text-fg border border-line hover:bg-bg3",
  ghost: "bg-transparent text-fg2 border-0 hover:bg-bg3 hover:text-fg",
  danger: "bg-transparent text-danger border border-line hover:bg-bg3",
  link: "bg-transparent text-fg2 border-0 p-0 h-auto hover:text-fg",
};

const spinner = <M>(h: HtmlBuilder<M>): Html =>
  h.span([h.AriaHidden(true), h.Class("inline-block size-3.5 rounded-full border-[1.5px] border-current border-r-transparent animate-spin motion-reduce:animate-none")]);

export interface ButtonOptions<M> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  disabled?: boolean;
  leading?: Html;
  trailing?: Html;
  className?: string;
  pressed?: boolean;
  /** Fully rounded, as packages/ui's Button with `pill`. */
  pill?: boolean;
  type?: "button" | "submit";
  onClick?: M;
  attrs?: ReadonlyArray<Attribute<M> | ChildAttribute>;
}

/** packages/ui's Button. A link-styled button takes no size. */
export function button<M>(h: HtmlBuilder<M>, { variant = "secondary", size = "sm", loading, disabled, leading, trailing, className, pressed, pill, type = "button", onClick, attrs = [] }: ButtonOptions<M>, children: Children): Html {
  const off = !!(disabled || loading);
  return h.button([
    h.Type(type),
    h.Disabled(off),
    ...(loading ? [h.Attribute("aria-busy", "true")] : []),
    h.Class(cn("inline-flex items-center justify-center whitespace-nowrap select-none", pill ? "rounded-pill" : size === "xl" ? "rounded-panel" : "rounded-control", variant !== "link" && SIZES[size], VARIANTS[variant], off && "opacity-50 pointer-events-none", className)),
    ...(pressed === undefined ? [] : [h.AriaPressed(String(pressed))]),
    ...(onClick ? [h.OnClick(onClick)] : []),
    ...attrs,
  ], [
    ...(loading ? [spinner(h)] : leading ? [h.span([h.Class("grid text-fg2 [.bg-accent_&]:text-accent-fg")], [leading])] : []),
    ...children,
    ...(trailing ? [h.span([h.Class("grid")], [trailing])] : []),
  ]);
}

const FOCUSABLE = 'a[href],button:not([disabled]),input,textarea,select,[tabindex]:not([tabindex="-1"])';

/**
 * packages/ui's Dialog, for the dialog inside `element`: the focus goes to its first control,
 * Tab stays inside, and the returned function gives the focus back to where it was.
 */
export function holdFocus(element: Element, { initialFocus = "first" }: { initialFocus?: "first" | "dialog" } = {}): () => void {
  const dialog = element.querySelector<HTMLElement>('[role="dialog"]');
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const focusables = () => Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
  (initialFocus === "dialog" ? dialog : focusables()[0] ?? dialog)?.focus();
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const all = focusables();
    const first = all[0], last = all[all.length - 1];
    if (!first || !last) { e.preventDefault(); return; }
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener("keydown", onKey, true);
  return () => { document.removeEventListener("keydown", onKey, true); before?.focus(); };
}

/**
 * packages/ui's Dialog: a backdrop (marked with `backdrop`, so a click on it can close the dialog)
 * around a labelled panel with its title and hint. Pair it with a Mount that calls `holdFocus`
 * and a Subscription for Escape and the backdrop.
 */
export const dialog = <M>(h: HtmlBuilder<M>, { title, hint = "Esc to close", backdrop, attrs = [], className }: { title: string; hint?: string; backdrop: string; attrs?: ReadonlyArray<Attribute<M> | ChildAttribute>; className?: string }, children: Children): Html =>
  h.div([h.Class("fixed inset-0 z-40 grid place-items-center bg-black/40 animate-fadein"), h.DataAttribute(backdrop, ""), ...attrs], [
    h.div([
      h.Role("dialog"), h.AriaModal(true), h.AriaLabel(title), h.Tabindex(-1),
      h.Class(cn("flex w-[min(520px,calc(100%-48px))] flex-col gap-4 rounded-card border border-line bg-bg2 p-6 shadow-overlay animate-rise outline-none", className)),
    ], [
      h.div([h.Class("flex items-center justify-between")], [h.div([h.Class("font-serif text-[20px]")], [title]), h.span([h.Class("text-[12px] text-fg2")], [hint])]),
      ...children,
    ]),
  ]);

/** packages/ui's ProgressBar: a share of 1, or null while the amount isn't known. */
export const progressBar = <M>(h: HtmlBuilder<M>, value: number | null, label: string): Html => {
  const v = value === null ? null : Math.max(0, Math.min(1, value || 0));
  return h.div([
    h.Role("progressbar"), h.AriaLabel(label),
    ...(v === null ? [] : [h.AriaValuemin(0), h.AriaValuemax(100), h.AriaValuenow(Math.floor(v * 100))]),
    h.Class("relative h-1.5 overflow-hidden rounded-pill bg-bg3"),
  ], [v === null
    ? h.div([h.Class("absolute inset-y-0 left-0 w-2/5 animate-sweep rounded-pill bg-accent motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40")], [])
    : h.div([h.Class("h-full rounded-pill bg-accent transition-[width] duration-slow ease-out"), h.Style({ width: `${v * 100}%` })], [])]);
};
