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

const FOCUSABLE = 'a[href],button:not([disabled]),input,textarea,select,[tabindex]:not([tabindex="-1"])';

/**
 * packages/ui's Dialog, for the dialog inside `element`: the focus goes to its first control,
 * Tab stays inside, and the returned function gives the focus back to where it was.
 */
export function holdFocus(element: Element): () => void {
  const dialog = element.querySelector<HTMLElement>('[role="dialog"]');
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const focusables = () => Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
  (focusables()[0] ?? dialog)?.focus();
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
