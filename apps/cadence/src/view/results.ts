import { Option } from "effect";
import type { Html } from "foldkit/html";
import { ArrowRight, Play, Square, Volume2 } from "lucide";
import { EXPRESSION, PHRASING } from "@readaloud/practice/judge";
import { MARK_TEXT, isMarked, type Marked } from "@readaloud/practice/marks";
import { Message, type Model, type Result } from "../model";
import { headline, plural, tap } from "../text";
import { closeButton, icon, meter, when, type H } from "./ui";

const PACE = ["Much too slow", "A little slow", "Steady", "A little fast", "Much too fast"];
const MARK_CLASS: Record<Marked, string> = { mispronounced: "hl hl-warm", substituted: "mark-substituted", skipped: "mark-skipped", unsure: "mark-unsure" };
const RING = 2 * Math.PI * 56;

const accuracyRing = (h: H, accuracy: number): Html =>
  h.div([h.Class("ring")], [
    h.svg([h.Role("img"), h.AriaLabel(`${accuracy}% accuracy`), h.Width("132"), h.Height("132"), h.ViewBox("0 0 132 132")], [
      h.circle([h.Class("ring-track"), h.Cx("66"), h.Cy("66"), h.R("56"), h.Fill("none"), h.StrokeWidth("12")]),
      ...when(accuracy > 0, h.circle([
        h.Class("ring-value"), h.Cx("66"), h.Cy("66"), h.R("56"), h.Fill("none"), h.StrokeWidth("12"), h.StrokeLinecap("round"),
        h.StrokeDasharray(`${(RING * accuracy) / 100} ${RING}`), h.Transform("rotate(-90 66 66)"),
      ])),
    ]),
    h.div([h.Class("ring-label"), h.AriaHidden(true)], [h.span([h.Class("ring-number tabular")], [`${accuracy}%`]), h.span([h.Class("ring-caption")], ["accuracy"])]),
  ]);

/** A scored reading: how it went, how it was read, and each word as it landed. */
export function results(model: Model, result: Result, h: H): Html {
  const { judgement, score, passage } = result;
  const words = judgement.words;
  const playing = Option.getOrNull(model.listen.playing);
  const mine = playing?.sound._tag === "Mine";
  const voice = playing?.sound._tag === "Voice";
  const open = model.sheet._tag === "Word" ? model.sheet.from : null;
  const { head, rest } = headline(result.phrase);
  const prosody = judgement.prosody;
  const marked = words.some((w) => isMarked(w.verdict));
  const unclear = score.unsure === 1 ? "One word was unclear, so it isn't counted." : score.unsure > 1 ? `${score.unsure} words were unclear, so they aren't counted.` : "";
  const note = [unclear, marked ? `${tap(model.coarsePointer)} a marked word to hear it and try again.` : ""].filter(Boolean).join(" ");
  const missed = score.missed.length;
  const stopIcon = () => icon(h, Square, 11, { fill: "currentColor" });
  const fluency = (name: string, value: string, gauge: Html) =>
    h.div([h.Class("fluency-row")], [h.span([h.Class("fluency-name")], [name]), h.span([h.Class("fluency-value")], [value]), gauge]);

  return h.div([h.Class("screen screen-gap"), h.DataAttribute("screen", "results")], [
    h.header([h.Class("topbar")], [closeButton(h, Message.ClickedCloseResults()), h.span([h.Class("topbar-title")], ["Results"]), h.span([h.Class("topbar-spacer")])]),

    h.main([h.Class("screen-main results-main")], [
      h.div([h.Class("results-head")], [
        h.h1([h.Class("results-title")], [head]),
        h.p([h.Class("results-sub")], [[rest, `+${plural(score.points, "point")}`].filter(Boolean).join(" · ")]),
      ]),

      h.section([h.AriaLabel("Score"), h.Class("card score")], [
        accuracyRing(h, score.accuracy),
        h.div([h.Class("score-side")], [
          h.div([], [h.span([h.Class("score-big tabular")], [String(score.wcpm)]), h.span([h.Class("score-cap")], ["words correct / min"])]),
          h.span([h.Class("rule")]),
          h.div([], [h.span([h.Class("score-mid tabular")], [`${score.correct} of ${score.counted}`]), h.span([h.Class("score-cap")], ["words read correctly"])]),
        ]),
      ]),

      h.section([h.AriaLabel("Fluency"), h.Class("list fluency")], prosody
        ? [
          fluency("Phrasing", `${prosody.phrasing} of ${PHRASING.length}`, meter(h, { value: prosody.phrasing, of: PHRASING.length, label: `Phrasing: ${PHRASING[prosody.phrasing - 1]}` })),
          fluency("Expression", `${prosody.expression} of ${EXPRESSION.length}`, meter(h, { value: prosody.expression, of: EXPRESSION.length, label: `Expression: ${EXPRESSION[prosody.expression - 1]}` })),
          fluency("Pace", PACE[prosody.pace - 1] ?? "", h.span([h.Role("img"), h.AriaLabel(`Pace: ${PACE[prosody.pace - 1]}`), h.Class("dots")], PACE.map((_, i) => h.span(i === prosody.pace - 1 ? [h.Class("on")] : [])))),
        ]
        : [h.p([h.Role("status"), h.Class("fluency-note")], [
          "Phrasing, expression and pace weren't checked this time. ",
          judgement.prosodyIssue === "no-key" ? "The reading judge needs a Gemini key, which is added in ReadAloud's Settings." : judgement.prosodyIssue ?? "",
        ])]),

      h.section([h.AriaLabel("Your reading, word by word"), h.Class("card take")], [
        h.div([h.Class("take-head")], [
          h.h2([], ["Your reading"]),
          h.div([h.Class("row"), h.Style({ gap: "6px" })], [
            h.button([h.Type("button"), h.Class("pill"), h.AriaPressed(String(mine)), h.OnClick(Message.ClickedListen({ kind: "mine" }))], [
              mine ? stopIcon() : icon(h, Play, 13), h.span([], [mine ? "Stop" : "Yours"]),
            ]),
            h.button([h.Type("button"), h.Class("pill"), h.AriaPressed(String(voice)), h.OnClick(Message.ClickedListen({ kind: "voice" }))], [
              voice ? stopIcon() : icon(h, Volume2, 13), h.span([], [voice ? (playing?.ready ? "Stop" : "Preparing…") : "Voice"]),
            ]),
          ]),
        ]),
        ...when(model.listen.error, h.p([h.Role("alert"), h.Class("small")], [model.listen.error])),
        h.div([h.Class("take-text")], words.flatMap((w, i) => {
          const space = i && w.space ? [" "] : [];
          if (!isMarked(w.verdict)) return [...space, `${w.pre}${w.word}${w.post}`];
          // Kept with its punctuation on one line: a button is a place the line may otherwise break.
          return [...space, h.span([h.Style({ whiteSpace: "nowrap" })], [
            ...when(w.pre, w.pre),
            h.button([
              h.Type("button"), h.Class(`mark ${MARK_CLASS[w.verdict]}`), h.AriaLabel(`${w.word}: ${MARK_TEXT[w.verdict].key.toLowerCase()}`),
              h.AriaHasPopup("dialog"), h.AriaExpanded(open === String(i)), h.OnClick(Message.ClickedMarkedWord({ index: i })),
            ], [w.word]),
            ...when(w.post, w.post),
          ])];
        })),
        h.div([h.AriaLabel("Key"), h.Class("key")], (["mispronounced", "substituted", "skipped", "unsure"] as const).map((v) =>
          h.div([], [h.span([h.AriaHidden(true), h.Class(MARK_CLASS[v])], ["word"]), h.span([], [MARK_TEXT[v].key])]))),
        ...when(note, h.p([h.Class("small")], [note])),
      ]),

      h.div([h.Class("stack results-actions")], [
        h.button([h.Type("button"), h.Class("btn btn-primary"), h.OnClick(Message.ClickedNextPassage())], [h.span([], ["Next passage"]), icon(h, ArrowRight, 20)]),
        h.div(missed ? [h.Class("grid2")] : [], [
          h.button([h.Type("button"), h.Class("btn btn-soft"), h.OnClick(Message.ClickedReadAgain({ passage }))], ["Read again"]),
          ...when(missed > 0, h.button([h.Type("button"), h.Class("btn btn-soft"), h.OnClick(Message.ClickedPractiseMissed())], [`Practise ${plural(missed, "word")}`])),
        ]),
      ]),
    ]),
  ]);
}
