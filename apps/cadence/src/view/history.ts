import type { Html } from "foldkit/html";
import { ChevronRight } from "lucide";
import { currentStreak } from "@readaloud/practice/progress";
import { Message, type Model } from "../model";
import { bandTitle, dayLabel, roundTitle } from "../text";
import { icon, when, type H } from "./ui";

export function history(model: Model, h: H): Html {
  const { progress, today } = model;
  const streak = currentStreak(progress, today);
  const rounds = [...progress.history].reverse();
  const stat = (number: string, label: string) =>
    h.div([h.Class("stat")], [h.span([h.Class("stat-number tabular")], [number]), h.span([h.Class("stat-label")], [label])]);

  return h.main([h.Class("page page-list"), h.Style({ gap: "20px" })], [
    h.header([h.Class("page-head")], [
      h.h1([h.Class("title")], ["History"]),
      h.p([h.Class("subtitle")], [`${progress.readerName} · ${bandTitle(progress.band)}`]),
    ]),
    h.div([h.Class("stats")], [
      stat(String(streak), "day streak"),
      stat(String(progress.history.length), progress.history.length === 1 ? "reading" : "readings"),
      stat(progress.points.toLocaleString("en-US"), "points"),
    ]),
    h.section([h.AriaLabel("Readings"), h.Class("section")], [
      h.h2([h.Class("section-label")], ["Readings"]),
      rounds.length
        ? h.div([h.Class("list")], rounds.map((round) => {
          const { title, author, passage } = roundTitle(round);
          const body = h.span([h.Class("list-body"), h.Style({ minHeight: "66px" })], [
            h.span([h.Class("list-main")], [
              h.span([h.Class("list-title")], [...when(passage, h.span([h.Class("sr-only")], ["Read again: "])), title]),
              h.span([h.Class("list-sub")], [[dayLabel(round.at, today), author].filter(Boolean).join(" · ")]),
            ]),
            h.span([h.Class("reading-score")], [
              h.span([h.Class("tabular")], [`${round.accuracy}%`]),
              h.span([h.Class("list-sub tabular")], [`${round.wcpm} / min`]),
            ]),
            ...when(passage, icon(h, ChevronRight, 18, { className: "chevron" })),
          ]);
          // A bundled passage can be read again; a news passage's words aren't kept.
          return passage
            ? h.keyed("button")(round.at, [h.Type("button"), h.Class("list-row"), h.OnClick(Message.ClickedReadAgain({ passage }))], [body])
            : h.keyed("div")(round.at, [h.Class("list-row")], [body]);
        }))
        : h.p([h.Class("empty")], ["Your readings will be listed here."]),
    ]),
  ]);
}
