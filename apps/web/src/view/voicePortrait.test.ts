// @vitest-environment jsdom
/**
 * The Foldkit portrait draws exactly the React portrait's elements, for every hair style,
 * expression, accessory and character.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
// The React portrait, from its file: packages/ui exports only the avatar around it.
import { VoicePortrait } from "../../../../packages/ui/src/components/VoicePortrait";
import { voicePortrait } from "@readaloud/ui/portraits";
import { portraitNodes } from "./voicePortrait";

type Portrait = ReturnType<typeof voicePortrait>;
type Node = ReturnType<typeof portraitNodes>[number];

const HAIR = ["wave", "crop", "bob", "curls", "sweep", "bun", "long", "coils", "quiff", "bald", "braid", "ponytail", "pixie", "locs", "sidepart", "mohawk"] as const;
const EXPRESSIONS = ["warm", "calm", "bright", "serious", "soft", "expressive"] as const;
const ACCESSORIES = ["none", "glasses", "earrings", "headphones", "scarf", "beard", "bowtie", "round-glasses", "stubble", "hairclip", "pendant", "bandana", "cap"] as const;
const CHARACTERS = ["human", "demon", "pirate", "fairy", "elf", "ogre", "wizard", "mermaid", "ghost", "knight", "queen", "monster", "dragon", "robot"] as const;

const base = voicePortrait({ name: "Easton", hue: 200, engine: "phonon" });
const cases: Portrait[] = [
  ...HAIR.map((hair) => ({ ...base, hair })),
  ...EXPRESSIONS.map((expression) => ({ ...base, expression })),
  ...ACCESSORIES.map((accessory) => ({ ...base, accessory })),
  ...CHARACTERS.map((character) => ({ ...base, character })),
  { ...base, presentation: "male" as const, expression: "warm" as const },
];

const number = (value: string) => (/^-?\d*\.?\d+$/.test(value) ? String(Number(value)) : value);

/** Each element as `tag a=1 b=2`, in document order. A <g> with no attributes is a React fragment, so only its children count. */
function flatten(element: Element, out: string[] = []): string[] {
  for (const child of Array.from(element.children)) {
    const attrs = Array.from(child.attributes).map((a) => `${a.name}=${number(a.value)}`).sort();
    if (!(child.tagName === "g" && !attrs.length)) out.push(`${child.tagName} ${attrs.join(" ")}`);
    flatten(child, out);
  }
  return out;
}

const svgOf = (markup: string) => new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;

function markupOf(nodes: ReadonlyArray<Node>): string {
  const write = ([tag, attrs, children]: Node): string =>
    `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(" ")}>${(children ?? []).filter(Boolean).map((c) => write(c as Node)).join("")}</${tag}>`;
  return `<svg xmlns="http://www.w3.org/2000/svg">${nodes.map(write).join("")}</svg>`;
}

describe("voice portrait", () => {
  test.each(cases.map((p) => [`${p.character} · ${p.hair} · ${p.expression} · ${p.accessory} · ${p.presentation}`, p] as const))("%s", (_name, p) => {
    const react = flatten(svgOf(renderToStaticMarkup(createElement(VoicePortrait, { portrait: p }))));
    expect(react.length).toBeGreaterThan(8);
    expect(flatten(svgOf(markupOf(portraitNodes(p))))).toEqual(react);
  });
});
