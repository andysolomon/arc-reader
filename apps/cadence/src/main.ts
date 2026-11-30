/**
 * A Foldkit program: The Elm Architecture on Effect. Definitions only; nothing runs here.
 *
 *   model.ts          Model + Messages (Schemas)
 *   commands.ts       side effects as values
 *   mic.ts            the microphone, a resource the Model holds open
 *   subscriptions.ts  work that lasts as long as the Model says: the voice, the meter, the coach
 *   update.ts         update + init
 *   view/             one file per screen
 *   main.ts           the view's root                       <- this file
 *   entry.ts          boots the browser Runtime (the only file that touches `document`)
 */
import { Option } from "effect";
import type { Document, Html } from "foldkit/html";
import { BookOpen, Bookmark, Clock } from "lucide";
import { Message, Screen, Sheet, type Model, type Tab } from "./model";
import { drill } from "./view/drill";
import { history } from "./view/history";
import { home } from "./view/home";
import { levelSheet, readersSheet } from "./view/readers";
import { reading } from "./view/reading";
import { results } from "./view/results";
import { icon, logo, type H } from "./view/ui";
import { wordSheet } from "./view/word";
import { words } from "./view/words";

export { Flags, Message, Model } from "./model";
export { managedResources, subscriptions } from "./subscriptions";
export { init, update } from "./update";

const TABS = [
  { id: "read", label: "Read", glyph: BookOpen },
  { id: "words", label: "Words", glyph: Bookmark },
  { id: "history", label: "History", glyph: Clock },
] as const;

/** The tabs: a tab bar on a phone, a sidebar with the app's name on a wide screen. */
const shell = (model: Model, h: H): Html => {
  const page: Record<Tab, () => Html> = { read: () => home(model, h), words: () => words(model, h), history: () => history(model, h) };
  return h.div([h.Class("shell")], [
    page[model.tab](),
    h.nav([h.AriaLabel("Primary"), h.Class("tabbar")], [
      h.span([h.Class("brand")], [logo(h), h.span([], ["Cadence"])]),
      ...TABS.map(({ id, label, glyph }) =>
        h.button([h.Type("button"), h.Class("tab"), ...(model.tab === id ? [h.AriaCurrent("page")] : []), h.OnClick(Message.ClickedTab({ tab: id }))], [
          icon(h, glyph, 23), h.span([], [label]),
        ])),
    ]),
  ]);
};

const screen = (model: Model, h: H): Html =>
  Screen.match(model.screen, {
    Tabs: () => shell(model, h),
    Reading: () => reading(model, h),
    Results: ({ result }) => results(model, result, h),
    Drill: (state) => drill(model, state, h),
  });

/** The sheet over the screen. It is drawn after the screen, on a layer of its own. */
const openSheet = (model: Model, h: H): Html =>
  Sheet.match(model.sheet, {
    Closed: () => h.empty,
    Readers: (state) => readersSheet(model, state, h),
    Level: () => levelSheet(model, h),
    Word: () => Option.match(model.practising, { onNone: () => h.empty, onSome: (practising) => wordSheet(model, practising, h) }),
  });

export const view = (model: Model, h: H): Document => ({
  title: "Cadence",
  // The root takes the page's #root, which the styles lay out. Each screen is keyed by what it
  // is, so it is built fresh rather than patched from the last one.
  body: h.div([h.Id("root")], [h.keyed("div")(model.screen._tag, [h.Class("app-screen")], [screen(model, h)]), openSheet(model, h)]),
});
