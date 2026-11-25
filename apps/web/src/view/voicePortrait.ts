/**
 * packages/ui's VoicePortrait and VoiceAvatar for Foldkit views: the same original vector
 * portraits, generic in the screen's Message. The SVG is kept as data (element, attributes,
 * children) and drawn by one helper, element for element as the React component drew it.
 */
import type { Html, HtmlBuilder } from "foldkit/html";
import { voiceSourceForEngine } from "@readaloud/tokens";
import { voicePortrait, type PortraitVoice } from "@readaloud/ui/portraits";
import { cn } from "./kit";

type Portrait = ReturnType<typeof voicePortrait>;
type Attrs = Readonly<Record<string, string | number>>;
type Node = readonly [tag: string, attrs: Attrs, children?: ReadonlyArray<Node | false | null>];

const ink = "#332D35";
const cream = "#FFF1DA";

const HAIR_FRONT: Record<Portrait["hair"], string> = {
  wave: "M27 49C17 20 36 12 51 15c24-5 31 18 22 36l-6-18q-16 7-27-5-1 15-13 21Z",
  crop: "M27 44V31c0-24 48-24 47 0v14l-8-15q-15 5-31 0Z",
  bob: "M24 54V33c0-27 52-27 52 0v21h-7V34H32v20Z",
  curls: "M27 48c-13-6-10-19-3-22-3-12 9-19 19-14 7-10 19-4 21 1 14-5 24 9 16 18 8 8 0 16-7 17l-5-17q-8 7-17 0-9 7-16 0Z",
  sweep: "M26 46C16 25 29 13 47 14c11-8 30 0 30 17l-5 17-6-21q-12 16-36 11Z",
  bun: "M27 48C16 18 35 17 50 17s33 1 23 31l-8-19q-15 10-30 0Z",
  long: "M25 50C16 15 39 12 50 16c13-5 36 0 25 36l-8-18q-12-3-17-12-3 11-17 15l-3 18Z",
  coils: "M25 43c-8-8-5-17 3-19-1-12 12-15 19-9 8-10 19-5 21 3 11-2 18 9 11 17 4 9-2 15-8 14l-4-17q-6 8-15 2-11 8-18 0l-5 17Z",
  quiff: "M26 46C16 30 24 18 35 18c5-12 17-12 23-7 18-4 25 9 20 19l-6 17-5-18q-14 9-35 4Z",
  bald: "M28 39q-5 3-1 12l5-12Zm44 0q5 3 1 12l-5-12Z",
  braid: "M27 45C17 14 40 10 50 16c19-5 30 9 24 31l-9-18Q42 41 32 29Z",
  ponytail: "M27 45C19 19 34 14 50 17c19-5 30 10 23 28l-8-18q-16 10-31 1Z",
  pixie: "M26 45 22 30l9-14 18-5 23 10 5 20-9-10-7-8-17 15 2-13-14 16-2 9Z",
  locs: "M25 41c-5-25 12-31 25-27 20-5 30 10 25 27l-7-9-3-12-4 17-9-2-3-15-5 16-9-3-2 12Z",
  sidepart: "M26 44V29c0-17 24-21 38-12l10 10v19l-9-18-2-5q-13 14-31 10Z",
  mohawk: "M40 30 37 16l8 3 4-15 7 11 6-5 3 21-12-5Z",
};

const g = (attrs: Attrs, children: ReadonlyArray<Node | false | null>): Node => ["g", attrs, children];
const path = (attrs: Attrs): Node => ["path", attrs];

function costume(p: Portrait): ReadonlyArray<Node> {
  switch (p.character) {
    case "pirate": return [path({ d: "M13 32 26 13l14 7q10-16 20 0l14-7 13 19q-35 10-74 0Z", fill: ink, stroke: p.accent, "stroke-width": 2 }), path({ d: "m48 23 6 6m0-6-6 6", stroke: cream, "stroke-width": 2 }), path({ d: "m30 39 39 16", stroke: ink, "stroke-width": 2.5 }), path({ d: "M32 43h15v7q-7 10-15 0Z", fill: ink })];
    case "wizard": return [path({ d: "m26 31 23-29 23 29", fill: p.clothing }), path({ d: "M18 34q30-13 63 0", stroke: p.clothing, "stroke-width": 8, "stroke-linecap": "round" }), path({ d: "m48 11 1.5 4.5H54l-3.5 3 1 4.5-3.5-3-4 3 1-4.5-3-3h4.5Z", fill: p.accent }), path({ d: "M35 65q15 17 30 0L50 95Z", fill: p.hairColor })];
    case "queen": return [path({ d: "m29 29-4-16 15 8L50 4l10 17 15-8-4 16Z", fill: "#EDF7FA", stroke: "#91BACA", "stroke-width": 1.5 }), path({ d: "m50 12 4 9-4 7-4-7Z", fill: "#91BACA" }), path({ d: "m31 72-12 6 15 18 9-10m26-14 12 6-15 18-9-10", fill: "#EDF7FA" })];
    case "mermaid": return [path({ d: "M31 28q-8-18 6-14 4-16 13-2 10-14 14 2 13-4 5 14Z", fill: p.accent }), path({ d: "m38 19 4 8m8-10v10m12-8-4 8", stroke: p.clothing, "stroke-width": 1.5 })];
    case "knight": return [path({ d: "M24 48V29c0-26 52-26 52 0v19l-8 8V33H32v23Z", fill: "#8CABB8" }), path({ d: "M50 10v20M28 31h44", stroke: "#DCEAF0", "stroke-width": 4 }), path({ d: "m27 77 23 15 23-15 12 25H15Z", fill: "#8CABB8" }), path({ d: "m32 83 18 12 18-12", stroke: "#DCEAF0", "stroke-width": 3 })];
    case "fairy": return [path({ d: "M80 65 89 89", stroke: p.accent, "stroke-width": 3 }), path({ d: "m77 53 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z", fill: p.accent })];
    case "ghost": return [path({ d: "m32 83-12-21 19 12 11 21 11-21 19-12-12 21", fill: p.clothing }), path({ d: "m34 54 10 2m12 0 10-2", stroke: "#7B8D94", "stroke-width": 3, "stroke-linecap": "round" })];
    default: return [];
  }
}

const robot = (p: Portrait): ReadonlyArray<Node> => [
  path({ d: "M18 103V87q0-16 18-16h28q18 0 18 16v16", fill: p.clothing }), path({ d: "M50 13v11", stroke: p.clothing, "stroke-width": 4 }),
  ["circle", { cx: 50, cy: 12, r: 5, fill: p.accent }], ["rect", { x: 18, y: 38, width: 64, height: 22, rx: 7, fill: p.accent }],
  ["rect", { x: 25, y: 25, width: 50, height: 47, rx: 15, fill: cream }], ["rect", { x: 31, y: 34, width: 38, height: 26, rx: 9, fill: p.clothing }],
  path({ d: "M39 44v5m22-5v5", stroke: cream, "stroke-width": 4, "stroke-linecap": "round" }), path({ d: "M44 54q6 4 12 0", stroke: p.accent, "stroke-width": 2, "stroke-linecap": "round" }),
  ["rect", { x: 39, y: 81, width: 22, height: 12, rx: 4, fill: p.accent }], path({ d: "M44 87h12", stroke: p.clothing, "stroke-width": 2 }),
];

const dragon = (p: Portrait): ReadonlyArray<Node> => [
  path({ d: "M10 100V69l21 15m59 16V69L69 84", fill: "#597763" }), path({ d: "M26 41 13 25l21 5m40 11 13-16-21 5", fill: "#597763" }),
  path({ d: "M32 30C13 22 24 5 28 5q-1 12 12 15m28 10C87 22 76 5 72 5q1 12-12 15", fill: p.accent }), path({ d: "M23 105V48q0-29 27-29t27 29v57", fill: "#37665B" }),
  path({ d: "m50 20-6 11 6 7 6-7Zm0 19-6 11 6 7 6-7Z", fill: "#739879" }), path({ d: "m31 45 13 4m12 0 13-4", stroke: ink, "stroke-width": 3, "stroke-linecap": "round" }),
  path({ d: "M33 51h10q-5 11-10 0m24 0h10q-5 11-10 0", fill: p.accent }), ["rect", { x: 29, y: 59, width: 42, height: 25, rx: 12, fill: "#739879" }],
  path({ d: "M38 68h1m22 0h1", stroke: ink, "stroke-width": 4, "stroke-linecap": "round" }), path({ d: "M39 77q11 5 22 0", stroke: ink, "stroke-width": 2 }),
  path({ d: "m34 78 3 10 5-8m24-2-3 10-5-8", fill: cream }), path({ d: "m38 87-5 18h34l-5-18", fill: p.accent }),
  path({ d: "M38 94h24m-26 7h28", stroke: "#37665B", "stroke-width": 2, opacity: 0.5 }),
];

const monster = (p: Portrait): ReadonlyArray<Node> => [
  path({ d: "m17 100 4-20-10-4 9-12-9-5 12-12-4-13 14 2 2-18 15 10 12-16 5 18 16-6-4 18 12 4-10 16 10 10-11 5 5 23Z", fill: p.clothing }),
  path({ d: "m29 30-3-17 14 14m25 0 9-16-1 22", fill: p.accent }), ["ellipse", { cx: 39, cy: 51, rx: 12, ry: 14, fill: cream }],
  ["ellipse", { cx: 65, cy: 48, rx: 9, ry: 11, fill: cream }], ["circle", { cx: 42, cy: 53, r: 4, fill: ink }], ["circle", { cx: 63, cy: 49, r: 4, fill: ink }],
  path({ d: "M31 72q19-9 39-1-3 23-21 20-14-1-18-19", fill: ink }), path({ d: "m38 71 4 10 5-11m9 0 4 9 4-8", fill: cream }),
  path({ d: "m29 89-3 7m45-9 4 8M18 54l8 2", stroke: p.halo, "stroke-width": 2, "stroke-linecap": "round", opacity: 0.45 }),
];

function eyes(p: Portrait): ReadonlyArray<Node> {
  const { expression } = p;
  if (expression === "expressive") return [path({ d: "m35 40 9-3m12 1 8 3" }), ["ellipse", { cx: 40, cy: 48, rx: 2.5, ry: 3.5, fill: ink, stroke: "none" }], ["ellipse", { cx: 60, cy: 48, rx: 2.5, ry: 3.5, fill: ink, stroke: "none" }]];
  if (expression === "soft" || expression === "calm") return [path({ d: "M35 41q5-2 9 0m12 0q5-2 9 0", opacity: 0.6 }), path({ d: "M36 49q4-3 8 0m12 0q4-3 8 0" })];
  return [path({ d: expression === "serious" ? "m35 40 9 2m12 0 9-2" : "M35 40q5-3 9 0m12 0q5-3 9 0", opacity: 0.7 }), path({ d: "M40 47v3m20-3v3", "stroke-width": 3.8 })];
}

function accessory(p: Portrait): ReadonlyArray<Node> {
  const { hairColor } = p;
  switch (p.accessory) {
    case "beard": return [path({ d: "M30 54q4 4 6 9l6-5h16l6 5q3-5 6-9c1 17-10 24-20 24S29 71 30 54m12 7q8 12 16 0Z", fill: hairColor, "fill-rule": "evenodd" })];
    case "glasses": return [g({ stroke: ink, "stroke-width": 2, fill: "none" }, [["rect", { x: 31, y: 43, width: 16, height: 12, rx: 5 }], ["rect", { x: 53, y: 43, width: 16, height: 12, rx: 5 }], path({ d: "M47 47h6m-25-1h3m38 0h3" })])];
    case "round-glasses": return [g({ stroke: ink, "stroke-width": 2.5 }, [["circle", { cx: 39, cy: 48, r: 10 }], ["circle", { cx: 61, cy: 48, r: 10 }], path({ d: "M49 46h2m-25 0h3m42 0h3" })])];
    case "stubble": return [path({ d: "M31 57q19 24 38 0c-3 14-12 18-19 18S34 71 31 57", fill: hairColor, opacity: 0.35 }), path({ d: "M38 66v2m5 1v2m7-1v2m7-3v2m5-5v2", stroke: hairColor, "stroke-width": 1.5, "stroke-linecap": "round" })];
    case "hairclip": return [path({ d: "m62 30 11 5m-13 0 11 5", stroke: p.accent, "stroke-width": 4, "stroke-linecap": "round" })];
    case "pendant": return [path({ d: "M37 77q13 24 26 0", stroke: p.accent, "stroke-width": 2 }), path({ d: "m50 86 5 7-5 7-5-7Z", fill: p.accent })];
    case "bandana": return [path({ d: "M26 28q24-12 48 0v9q-24-10-48 0Z", fill: p.accent }), path({ d: "m73 31 13-5-3 14-11-3Z", fill: p.accent }), path({ d: "m35 30 3-2 3 2-3 2Zm20-1 3-2 3 2-3 2Z", fill: cream })];
    case "cap": return [path({ d: "M24 30q2-24 26-24t26 24Z", fill: p.clothing }), path({ d: "M20 31q29-9 62 0", stroke: p.accent, "stroke-width": 7, "stroke-linecap": "round" }), path({ d: "M50 7v18", stroke: p.accent, "stroke-width": 2 })];
    case "earrings": return [g({ stroke: p.accent, "stroke-width": 3 }, [["circle", { cx: 28, cy: 61, r: 3 }], ["circle", { cx: 72, cy: 61, r: 3 }]])];
    case "scarf": return [path({ d: "M31 75q18 13 38 0l3 10q-22 12-43-1Z", fill: p.accent }), path({ d: "m55 86 13-1 5 19H57Z", fill: p.accent }), path({ d: "m34 81 18 5m9 5 7-1", stroke: p.clothing, "stroke-width": 2, opacity: 0.35 })];
    case "bowtie": return [path({ d: "m50 85-12-7v14Zm0 0 12-7v14Z", fill: p.accent }), ["circle", { cx: 50, cy: 85, r: 3, fill: cream }]];
    case "headphones": return [path({ d: "M24 51v-9a26 26 0 0 1 52 0v9", stroke: p.clothing, "stroke-width": 6 }), ["rect", { x: 20, y: 44, width: 9, height: 19, rx: 4, fill: p.accent }], ["rect", { x: 71, y: 44, width: 9, height: 19, rx: 4, fill: p.accent }]];
    default: return [];
  }
}

function person(p: Portrait): ReadonlyArray<Node | false> {
  const { character, expression, hair } = p;
  const skin = character === "demon" ? "#C46A59" : character === "ogre" ? "#9BAE6F" : character === "ghost" ? "#CDD9D6" : p.skin;
  const hairColor = character === "mermaid" ? "#285E66" : p.hairColor;
  const long = hair === "long" || hair === "wave" || hair === "bob";
  const smile = expression === "warm" || expression === "bright" || expression === "expressive";
  const q = { ...p, hairColor };
  return [
    character === "fairy" && path({ d: "M30 77C-1 46 2 95 35 93M70 77c31-31 28 18-5 16", fill: "#F5EDF7", stroke: p.accent, "stroke-width": 2 }),
    long && path({ d: hair === "bob" ? "M24 48c-2-42 54-43 53 0l4 30q-29 14-59 0Z" : "M25 49C17 7 78 5 77 46c-4 21 11 28 8 43H16c-5-17 12-21 9-40Z", fill: hairColor }),
    hair === "coils" && path({ d: "M21 57C6 48 15 35 19 32c-7-13 9-21 17-19C44 1 56 9 60 11c16-6 27 6 23 16 14 9 12 22 2 28l-3 17H23Z", fill: hairColor }),
    hair === "bun" && g({}, [["circle", { cx: 53, cy: 18, r: 14, fill: hairColor }], path({ d: "M38 17q15-10 26 1", stroke: cream, "stroke-opacity": 0.18, "stroke-width": 3, "stroke-linecap": "round" })]),
    hair === "ponytail" && g({}, [path({ d: "M65 26C79 7 96 20 85 40c-7 13-4 22 2 25-22 2-23-18-16-28Z", fill: hairColor }), path({ d: "m69 26 7 5", stroke: p.accent, "stroke-width": 4 })]),
    hair === "braid" && g({ fill: hairColor }, [["ellipse", { cx: 73, cy: 52, rx: 9, ry: 12 }], ["ellipse", { cx: 75, cy: 67, rx: 8, ry: 11 }], ["ellipse", { cx: 73, cy: 82, rx: 7, ry: 10 }], path({ d: "m69 89 8 1 2 10-13-1Z" }), path({ d: "m67 63 12-5m-11 20 12-5", stroke: cream, "stroke-opacity": 0.2, "stroke-width": 2 })]),
    hair === "locs" && path({ d: "M25 35v36m8-46v52m34-52v52m8-42v36", stroke: hairColor, "stroke-width": 9, "stroke-linecap": "round" }),
    path({ d: "M9 104c2-23 13-28 30-31h22c18 3 29 8 31 31", fill: p.clothing }),
    path({ d: "m38 75 12 17 13-17", fill: p.accent }),
    path({ d: "M41 64h18v15q-9 10-18 0Z", fill: skin }),
    path({ d: "M41 66q9 7 18 0v7q-10 6-18 0Z", fill: ink, opacity: 0.12 }),
    path({ d: "m37 75 13 17-15-6-4-8m32-3L50 92l16-6 4-8", fill: cream, opacity: 0.2 }),
    path({ d: character === "elf" || character === "ogre" ? "M33 45 14 34q0 23 20 23m33-12 19-11q0 23-20 23" : "M32 45c-12-6-13 13 0 14m36-14c12-6 13 13 0 14", fill: skin }),
    path({ d: expression === "serious" || p.presentation === "male" ? "M28 39q0-21 22-21t22 21l-3 21-10 13H41L30 60Z" : "M28 39q0-21 22-21t22 21l-2 17c-2 13-12 19-20 19s-18-6-20-19Z", fill: skin }),
    path({ d: "M31 48v8c1 8 5 12 10 15-8-3-12-8-13-17Z", fill: ink, opacity: 0.09 }),
    path({ d: HAIR_FRONT[hair], fill: hairColor }),
    character === "demon" && path({ d: "M31 30C12 24 20 9 21 8c1 10 10 9 16 16m32 6C88 24 80 9 79 8c-1 10-10 9-16 16", fill: "#50313D" }),
    g({ stroke: ink, "stroke-width": 2.2, "stroke-linecap": "round" }, eyes(p)),
    path({ d: "m50 49-2 8h4", stroke: ink, "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0.3 }),
    smile && g({ fill: "#C66B65", opacity: 0.35 }, [["ellipse", { cx: 35, cy: 57, rx: 4, ry: 2.5 }], ["ellipse", { cx: 65, cy: 57, rx: 4, ry: 2.5 }]]),
    ...(expression === "bright" || expression === "expressive"
      ? [path({ d: "M41 61h18c-1 10-16 10-18 0", fill: ink }), path({ d: "M43 61h14v3H43Z", fill: cream })]
      : [path({ d: smile ? "M43 63q7 6 14 0" : expression === "soft" ? "M45 64q5 3 10 0" : "M44 64h12", stroke: ink, "stroke-width": 2, "stroke-linecap": "round" })]),
    character === "ogre" && path({ d: "m39 66 1-10 6 11m15-1-1-10-6 11", fill: cream }),
    ...accessory(q),
    ...costume(q),
  ];
}

/** The portrait's elements, as VoicePortrait drew them. Pure, so it is tested on its own. */
export function portraitNodes(p: Portrait): ReadonlyArray<Node> {
  const figure = p.character === "robot" ? robot(p) : p.character === "dragon" ? dragon(p) : p.character === "monster" ? monster(p) : person(p);
  return [
    path({ fill: p.background, d: "M0 0h100v100H0z" }),
    path({ fill: p.halo, d: "M12 100V48a38 38 0 0 1 76 0v52Z" }),
    ["circle", { cx: 84, cy: 24, r: 3, fill: p.accent }],
    path({ d: "M15 35v8m-4-4h8", stroke: p.clothing, "stroke-width": 2, "stroke-linecap": "round", opacity: 0.35 }),
    ...figure.filter((node): node is Node => !!node),
    ["circle", { cx: 50, cy: 50, r: 48.5, stroke: p.background, "stroke-width": 3 }],
  ];
}

type ElementFn = (attributes: ReadonlyArray<unknown>, children?: ReadonlyArray<Html>) => Html;

const draw = <M>(h: HtmlBuilder<M>, [tag, attrs, children]: Node): Html => {
  const element = (h as unknown as Record<string, ElementFn>)[tag]!;
  const attributes = Object.entries(attrs).map(([key, value]) => h.Attribute(key, String(value)));
  return children ? element(attributes, children.filter((child): child is Node => !!child).map((child) => draw(h, child))) : element(attributes);
};

/** packages/ui's VoicePortrait. */
export const portrait = <M>(h: HtmlBuilder<M>, p: Portrait): Html =>
  h.svg([
    h.Xmlns("http://www.w3.org/2000/svg"), h.ViewBox("0 0 100 100"), h.Width("100%"), h.Height("100%"), h.Fill("none"),
    h.AriaHidden(true), h.Attribute("focusable", "false"), h.Style({ display: "block", "border-radius": "inherit" }),
  ], portraitNodes(p).map((node) => draw(h, node)));

/**
 * packages/ui's VoiceAvatar, not interactive: the server's picture of the voice when there is
 * one, else its drawn portrait. Unlike the React avatar it doesn't swap a picture that fails to
 * load for the portrait; pictures come from the app's own server, which Settings lets you check.
 */
export function voiceAvatar<M>(h: HtmlBuilder<M>, voice: PortraitVoice, { size = 24, image }: { size?: number; image?: string | null } = {}): Html {
  const source = voice.engine ? voiceSourceForEngine(voice.engine) : null;
  const p = voicePortrait(voice);
  return h.span([
    h.AriaHidden(true),
    h.Class(cn("inline-grid shrink-0 place-items-center overflow-hidden rounded-full border-0 p-0 leading-none select-none")),
    ...(source ? [h.DataAttribute("voice-source", source)] : []),
    h.Style({ width: `${size}px`, height: `${size}px`, background: p.background }),
  ], [
    image
      ? h.img([
        h.Src(image), h.Alt(""), h.Width(String(size)), h.Height(String(size)), h.Attribute("loading", "lazy"), h.Attribute("decoding", "async"),
        h.Style({ width: `${size}px`, height: `${size}px`, "object-fit": "cover", "border-radius": "50%", border: `${Math.max(2, size * 0.055)}px solid ${p.background}`, "box-sizing": "border-box" }),
      ])
      : portrait(h, p),
  ]);
}
