import { Option } from "effect";
import type { Html } from "foldkit/html";
import { Bookmark, ChevronRight, Clock, Flame, Mic, Square, Volume2 } from "lucide";
import { BANDS } from "@readaloud/practice/bands";
import { currentStreak, toGo } from "@readaloud/practice/progress";
import { displayText, wordCount } from "@readaloud/practice/words";
import { Message, type Model } from "../model";
import { SHORT_BAND, authorOf, plural, readingTime } from "../text";
import { readyPassage } from "../update";
import { icon, segmented, when, type H } from "./ui";

/** The Read tab: the next passage, the level, and how the reader is doing. */
export function home(model: Model, h: H): Html {
  const { progress, deck, listen } = model;
  const name = progress.readerName;
  const streak = currentStreak(progress, model.today);
  const pending = toGo(progress.words).length;
  const last = progress.history.at(-1);
  const ready = Option.getOrNull(readyPassage(deck));
  const playing = Option.getOrNull(listen.playing);
  const hearing = playing !== null;

  const row = (message: Message, glyph: Html, label: string, value: string) =>
    h.button([h.Type("button"), h.Class("list-row"), h.Style({ minHeight: "58px" }), h.OnClick(message)], [
      h.span([h.Class("icon-tile")], [glyph]),
      h.span([h.Class("list-body"), h.Style({ gap: "8px", padding: "0 14px 0 0" })], [
        h.span([h.Class("list-main"), h.Style({ fontSize: "17px" })], [label]),
        h.span([h.Class("list-value")], [value]),
        icon(h, ChevronRight, 18, { className: "chevron" }),
      ]),
    ]);

  return h.main([h.Class("page home")], [
    h.header([h.Class("title-row")], [
      h.div([h.Class("page-head"), h.Style({ gap: "2px" })], [
        h.span([h.Class("eyebrow")], ["Cadence"]),
        h.h1([h.Class("title")], ["Practice"]),
      ]),
      h.div([h.Class("row"), h.Style({ gap: "8px" })], [
        h.div([h.Class("chip chip-surface"), h.Role("img"), h.AriaLabel(streak ? `${plural(streak, "day")} streak` : "No streak yet")], [
          icon(h, Flame, 16, { className: "flame" }),
          h.span([], [plural(streak, "day")]),
        ]),
        h.button([h.Type("button"), h.Class("avatar"), h.AriaLabel(`Reading as ${name}. Change reader`), h.OnClick(Message.ClickedReaders())], [(name.trim()[0] ?? "R").toUpperCase()]),
      ]),
    ]),

    h.section([h.AriaLabel("Next passage"), h.Class("card next")], [
      h.div([h.Class("next-text")], [
        h.span([h.Class("next-label")], ["Next passage"]),
        ...(ready
          ? [
            h.div([h.Class("page-head")], [
              h.h2([h.Class("next-title")], [ready.title]),
              h.span([h.Class("next-meta")], [[authorOf(ready), plural(wordCount(ready.text), "word"), readingTime(ready.text)].filter(Boolean).join(" · ")]),
            ]),
            h.p([h.Class("next-preview")], [displayText(ready.text)]),
          ]
          : [h.p([h.Role("status"), h.Class("next-meta")], [deck.status === "Failed" ? "Couldn't load a passage. Try another." : "Finding a passage…"])]),
      ]),
      h.div([h.Class("next-actions")], [
        h.button([h.Type("button"), h.Class("btn btn-primary"), h.Disabled(!ready), h.OnClick(Message.ClickedStartReading())], [icon(h, Mic, 20), h.span([], ["Start reading"])]),
        h.div([h.Class("grid2")], [
          h.button([h.Type("button"), h.Class("btn btn-text"), h.Disabled(!ready), h.AriaPressed(String(hearing)), h.OnClick(Message.ClickedListen({ kind: "voice" }))], [
            hearing ? icon(h, Square, 14, { fill: "currentColor" }) : icon(h, Volume2, 17),
            h.span([], [hearing ? (playing.ready ? "Stop" : "Preparing…") : "Hear it first"]),
          ]),
          h.button([h.Type("button"), h.Class("btn btn-text"), h.Disabled(deck.status === "Loading"), h.OnClick(Message.ClickedAnotherPassage())], ["Another passage"]),
        ]),
        ...when(listen.error, h.p([h.Role("alert"), h.Class("small"), h.Style({ paddingBottom: "12px" })], [listen.error])),
      ]),
    ]),

    h.div([h.Class("home-side")], [
      h.section([h.AriaLabel("Level"), h.Class("section")], [
        h.h2([h.Class("section-label")], ["Level"]),
        segmented(h, { label: "Level", role: "radiogroup", value: progress.band, onChange: (band) => Message.PickedBand({ band }), options: BANDS.map((b) => ({ id: b.id, label: SHORT_BAND[b.id] })) }),
      ]),
      h.section([h.AriaLabel("Progress"), h.Class("list")], [
        row(Message.ClickedTab({ tab: "words" }), icon(h, Bookmark, 17), "Words to practise", String(pending)),
        row(Message.ClickedTab({ tab: "history" }), icon(h, Clock, 17), "Last reading", last ? `${last.accuracy}%` : "None yet"),
      ]),
    ]),
  ]);
}
