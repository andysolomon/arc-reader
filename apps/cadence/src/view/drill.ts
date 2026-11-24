import { Option } from "effect";
import type { Html } from "foldkit/html";
import { ArrowRight } from "lucide";
import { Message, type Model, type Screen } from "../model";
import { closeButton, icon, when, type H } from "./ui";
import { cleanReads, tag, wordBody } from "./word";

/** One word at a time, each with Hear it and Try this word, then back to where the drill began. */
export function drill(model: Model, { words, index }: Extract<Screen, { _tag: "Drill" }>, h: H): Html {
  const practising = Option.getOrNull(model.practising);
  const last = index >= words.length - 1;
  if (!practising) return h.empty;
  return h.div([h.Class("screen screen-gap"), h.DataAttribute("screen", "drill")], [
    h.header([h.Class("topbar")], [
      closeButton(h, Message.ClickedStopDrill(), "Stop practising"),
      h.span([h.Class("topbar-title")], ["Practise your words"]),
      h.span([h.Class("topbar-spacer")]),
    ]),
    h.main([h.Class("screen-main")], [
      h.div([h.Class("drill-progress")], [
        h.div([h.Role("img"), h.AriaLabel(`Word ${index + 1} of ${words.length}`), h.Class("drill-steps")], words.map((_, n) => h.span(n <= index ? [h.Class("on")] : []))),
        h.span([h.Role("status"), h.Class("drill-status")], [`Word ${index + 1} of ${words.length} · listen, then say just the word`]),
      ]),
      h.section([h.AriaLabel("Word to practise"), h.Class("card drill-card")], [
        h.div([h.Class("drill-card-head")], [tag(h, practising.word), cleanReads(model, h, practising.word.word)]),
        ...wordBody(model, practising, h),
      ]),
      h.div([h.Class("stack")], [
        h.button([h.Type("button"), h.Class("btn btn-primary"), h.OnClick(Message.ClickedDrillNext())], [
          h.span([], [last ? "Finish" : "Next word"]), ...when(!last, icon(h, ArrowRight, 20)),
        ]),
        h.div([h.Class("grid2")], [
          h.button([h.Type("button"), h.Class("btn btn-soft"), h.Disabled(index === 0), h.OnClick(Message.ClickedDrillPrevious())], ["Previous"]),
          h.button([h.Type("button"), h.Class("btn btn-soft"), h.OnClick(Message.ClickedStopDrill())], ["Stop practising"]),
        ]),
      ]),
    ]),
  ]);
}
