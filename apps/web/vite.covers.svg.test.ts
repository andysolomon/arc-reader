import { describe, expect, it } from "vitest";
import { COBALT, INK, cleanSvg, svgMessages } from "./vite.covers.svg";

const lines = (n: number, extra = "") => Array.from({ length: n }, (_, i) => `<line x1="${i}" y1="0" x2="${i}" y2="10"${extra}/>`).join("");

describe("an SVG drawn by a text model", () => {
  it("keeps the drawing, in the cover's two inks, in its own box", () => {
    const svg = cleanSvg(`Here you go:\n\`\`\`svg\n<svg width="900" height="900" viewBox="0 0 10 10" stroke="#000"><g transform="rotate(-3 320 256)">${lines(8)}<circle cx="5" cy="5" r="2" fill="#4050ff" stroke="red"/></g></svg>\n\`\`\``)!;
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 640 512" stroke="#181916" fill="none">/);
    expect(svg).not.toContain("900");
    expect(svg).toContain('<g transform="rotate(-3 320 256)">');
    expect(svg).toContain(`<circle cx="5" cy="5" r="2" fill="${COBALT}" stroke="${INK}"/>`);
    expect(svg.endsWith("</g></svg>")).toBe(true);
  });

  it("drops everything that is not a line drawing: scripts, handlers, links, styles, text and references", () => {
    const svg = cleanSvg(`<svg onload="alert(1)" xmlns:xlink="http://www.w3.org/1999/xlink">
      <script>alert(1)</script><style>*{fill:red}</style>
      <text x="1" y="1">SECRET</text><foreignObject><div>hi</div></foreignObject>
      <a href="javascript:alert(1)"><path d="M0 0L1 1"/></a>
      <use href="#x"/><image href="https://evil.example/x.png"/>
      <!-- a note -->
      <path d="M0 0L10 10" onclick="alert(1)" style="fill:url(https://evil.example)" stroke="url(#g)" filter="url(#f)"/>
      ${lines(8)}
    </svg>`)!;
    expect(svg).not.toMatch(/script|style|alert|SECRET|foreignObject|href|evil|url\(|<text|<use|<image|<a[ >]|onload|onclick|filter|xlink|note/i);
    expect(svg).toContain(`<path d="M0 0L10 10" stroke="${INK}"/>`);
  });

  it("refuses an answer with no drawing, one cut off, one with almost nothing drawn, or markup it cannot read", () => {
    expect(cleanSvg("I cannot draw that.")).toBeNull();
    expect(cleanSvg(`<svg viewBox="0 0 640 512">${lines(20)}`)).toBeNull();
    expect(cleanSvg(`<svg>${lines(3)}</svg>`)).toBeNull();
    expect(cleanSvg(`<svg><![CDATA[ x ]]>${lines(8)}</svg>`)).toBeNull();
    expect(cleanSvg(`<svg><g>${lines(8)}</svg>`)).toBeNull();
  });

  it("asks for lines without lettering, and passes the brief on as written", () => {
    const [system, user] = svgMessages("Subject: a clipboard with a checklist.");
    expect(system.content).toContain('viewBox="0 0 640 512"');
    expect(system.content).toMatch(/No text, letters, numbers/);
    expect(user).toEqual({ role: "user", content: "Subject: a clipboard with a checklist." });
  });
});
