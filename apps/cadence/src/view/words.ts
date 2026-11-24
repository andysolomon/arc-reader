import type { Html } from "foldkit/html";
import { ChevronRight, Mic } from "lucide";
import { CLEAN_TO_MASTER, toGo } from "@readaloud/practice/progress";
import { wordKey } from "@readaloud/practice/words";
import { Message, type Model } from "../model";
import { missedWhen } from "../text";
import { icon, meter, segmented, when, type H } from "./ui";

/** The word bank: what the reader has missed, and what they have since mastered. */
export function words(model: Model, h: H): Html {
  const bank = model.progress.words;
  const tab = model.wordsTab;
  const pending = toGo(bank);
  const done = Object.values(bank).filter((w) => w.clean >= CLEAN_TO_MASTER).sort((a, b) => b.lastAt - a.lastAt);
  const shown = tab === "todo" ? pending : done;

  return h.main([h.Class("page page-list"), h.Style({ gap: "20px" })], [
    h.header([h.Class("page-head")], [
      h.h1([h.Class("title")], ["Words"]),
      h.p([h.Class("subtitle")], ["A word is mastered after three clean reads."]),
    ]),
    segmented(h, {
      label: "Word bank", role: "tablist", value: tab, onChange: (next) => Message.PickedWordsTab({ tab: next }),
      options: [{ id: "todo", label: `To practise · ${pending.length}` }, { id: "mastered", label: `Mastered · ${done.length}` }],
    }),
    shown.length
      ? h.keyed("section")(tab, [h.AriaLabel(tab === "todo" ? "Words to practise" : "Mastered words"), h.Class("list")], shown.map((w) => {
        const clean = Math.min(w.clean, CLEAN_TO_MASTER);
        return h.keyed("button")(wordKey(w.word), [h.Type("button"), h.Class("list-row"), h.AriaHasPopup("dialog"), h.OnClick(Message.ClickedBankWord({ key: wordKey(w.word) }))], [
          h.span([h.Class("list-body")], [
            h.span([h.Class("list-main")], [
              h.span([h.Class("list-title")], [w.word]),
              h.span([h.Class("list-sub")], [tab === "todo" ? missedWhen(w, model.today) : "Mastered"]),
            ]),
            meter(h, { value: clean, of: CLEAN_TO_MASTER, label: `${clean} of ${CLEAN_TO_MASTER} clean reads` }),
            icon(h, ChevronRight, 18, { className: "chevron" }),
          ]),
        ]);
      }))
      : h.p([h.Class("empty")], [tab === "todo"
        ? (done.length ? "Nothing to practise. Every word you missed is mastered." : "Words you miss in a reading are kept here to practise.")
        : "Words you've read cleanly three times will show here."]),
    ...when(tab === "todo" && pending.length > 0, h.button([h.Type("button"), h.Class("btn btn-primary"), h.OnClick(Message.ClickedPractiseBank())], [
      icon(h, Mic, 20), h.span([], ["Practise my words"]),
    ])),
  ]);
}
