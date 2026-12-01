/**
 * Cover art drawn by a text model as SVG, for servers whose image budget is a chat subscription.
 *
 * The answer is never served as the model wrote it. It is read tag by tag and written out again
 * from a short list of drawing elements and attributes, in the cover's two inks, so what reaches
 * a phone can hold no script, link, style, text or reference to anything outside itself.
 */

export const SVG_VIEWBOX = "0 0 640 512";
export const INK = "#181916";
export const COBALT = "#4050FF";

const SYSTEM = `You are an editorial illustrator who draws in SVG. You get a brief for one illustration in a reading app and answer with the drawing.

Look: fine pen-and-ink line work with hatching, near-black ink ${INK} only, on NO background (it is transparent; the page behind is warm off-white paper). Exactly one accent colour, cobalt ${COBALT}, on the one small detail the brief names. No grey fills, no gradients, no shadows, no frame, no ground line, no scenery. Keep the brief's subject and composition; ignore what it says about format, size or paper, and draw within the viewBox below.

Answer with ONE complete <svg> element and nothing else: no prose, no code fence. Use viewBox="${SVG_VIEWBOX}". Use only path, line, polyline, polygon, circle, ellipse, rect and g, with stroke="${INK}" (or ${COBALT} for the accent), fill="none" except small solid ink or cobalt details, stroke-linecap="round", and stroke widths between 1 and 3. No text, letters, numbers, labels or logos. No <text>, <image>, <use>, <style>, <script>, <defs>, filters, gradients or links. Draw with care and detail: 60 to 200 elements.`;

/** The chat request for one cover: the house rules, then the brief the image model would get. */
export function svgMessages(brief: string): { role: "system" | "user"; content: string }[] {
  return [{ role: "system", content: SYSTEM }, { role: "user", content: brief }];
}

const SHAPES = new Set(["path", "line", "polyline", "polygon", "circle", "ellipse", "rect"]);
const ELEMENTS = new Set(["svg", "g", ...SHAPES]);
const GEOMETRY = new Set(["d", "points", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "transform"]);
const PAINT = new Set(["stroke", "fill"]);
const STYLE = new Set(["stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-miterlimit", "fill-rule", "opacity", "stroke-opacity", "fill-opacity"]);
/** Numbers, path commands, transform functions and keywords: nothing that can name a URL or open a string. */
const VALUE = /^[-+0-9a-zA-Z.,\s()%]*$/;
const LIMIT = 400_000;

/** Ink stays ink and the accent stays cobalt; any other colour is drawn in ink. */
function paint(value: string): string {
  const v = value.trim().toLowerCase();
  if (v === "none" || v === "transparent") return "none";
  if (v === COBALT.toLowerCase() || /^#(?:4050ff|45f)$/.test(v) || v === "blue") return COBALT;
  return INK;
}

/**
 * The drawing, rewritten from what is allowed, or null when there is no drawing to keep: no
 * `<svg>`, an answer cut off before it closed, or almost nothing drawn.
 */
export function cleanSvg(answer: string): string | null {
  const start = answer.search(/<svg[\s>]/i);
  const end = answer.lastIndexOf("</svg>");
  if (start < 0 || end < start || end - start > LIMIT) return null;
  const source = answer.slice(start, end + 6);
  const out: string[] = [];
  /** Open elements as written: an element that is not kept hides everything inside it. */
  const open: { name: string; kept: boolean }[] = [];
  let shapes = 0;
  const tag = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!--[\s\S]*?-->|<[^>]*>/g;
  for (const match of source.matchAll(tag)) {
    const [whole, closing, rawName, rawAttrs = "", selfClosing] = match;
    if (!rawName) {
      // A comment is dropped; anything else in angle brackets that is not a plain tag ends the drawing.
      if (whole.startsWith("<!--")) continue;
      return null;
    }
    const name = rawName.toLowerCase();
    const hidden = open.some((element) => !element.kept);
    if (closing) {
      const top = open.pop();
      if (!top || top.name !== name) return null;
      if (top.kept) out.push(`</${name}>`);
      continue;
    }
    const kept = !hidden && ELEMENTS.has(name) && (name === "svg") === (open.length === 0);
    if (!selfClosing) open.push({ name, kept });
    if (!kept) continue;
    const attrs: string[] = [];
    if (name === "svg") attrs.push(`xmlns="http://www.w3.org/2000/svg"`, `viewBox="${SVG_VIEWBOX}"`);
    for (const [, rawKey, , double, single] of rawAttrs.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      const key = rawKey.toLowerCase();
      const value = (double ?? single ?? "").trim();
      // A colour is never copied, only read for which of the two inks it means.
      if (PAINT.has(key)) { attrs.push(`${key}="${paint(value)}"`); continue; }
      if (!VALUE.test(value) || value.length > 20_000) continue;
      // The drawing's own size and box are set above.
      if (STYLE.has(key) || (GEOMETRY.has(key) && name !== "svg")) attrs.push(`${key}="${value}"`);
    }
    // Lines unless told otherwise: a shape that names no fill is outlined, not filled black.
    if (name === "svg") {
      if (!attrs.some((attr) => attr.startsWith("fill="))) attrs.push(`fill="none"`);
      if (!attrs.some((attr) => attr.startsWith("stroke="))) attrs.push(`stroke="${INK}"`);
    }
    if (SHAPES.has(name)) shapes++;
    out.push(`<${name}${attrs.length ? ` ${attrs.join(" ")}` : ""}${selfClosing ? "/" : ""}>`);
  }
  if (open.length || shapes < 8) return null;
  return out.join("");
}
