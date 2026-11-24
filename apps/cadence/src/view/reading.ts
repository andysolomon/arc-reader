import { Option } from "effect";
import type { Html } from "foldkit/html";
import { ChevronDown, Mic, Square, Volume2 } from "lucide";
import type { LiveState } from "@readaloud/practice/live";
import { displayText, tokens } from "@readaloud/practice/words";
import { Message, type Model } from "../model";
import { bandTitle, byline, clock, plural, tap } from "../text";
import { readyPassage } from "../update";
import { closeButton, icon, roundButton, when, type H } from "./ui";

/** Heights and delays of the four bars that move while the judge listens. */
const LISTENING = [[12, -0.2], [28, -0.6], [18, -0.9], [10, -0.4]] as const;

/** The passage while it is read: words dim as the reader gets to them, the next one is picked out, and misses are marked. */
function livePassage(h: H, text: string, live: LiveState): Html {
  return h.p([h.Class("passage"), h.DataAttribute("live-cursor", String(live.cursor))], tokens(text).flatMap((t, i) => {
    const space = i && t.space ? [" "] : [];
    const verdict = live.words[i]?.verdict;
    const read = i < live.cursor;
    const edge = read ? [h.Class("read")] : [];
    if (verdict === "mispronounced" || verdict === "substituted" || verdict === "skipped") {
      return [
        ...space,
        h.span(edge, [t.pre]),
        h.span([h.DataAttribute("live-mark", verdict), h.Class(verdict === "mispronounced" ? "hl hl-warm" : `mark-${verdict}`)], [t.word]),
        h.span(edge, [t.post]),
      ];
    }
    if (i === live.cursor && live.cursor > 0) return [...space, t.pre, h.span([h.Class("hl hl-here")], [t.word]), t.post].filter((child) => child !== "");
    return [...space, h.span([...(read ? [h.DataAttribute("read", "true")] : []), ...edge], [`${t.pre}${t.word}${t.post}`])];
  }));
}

/** One reading, from "ready" through recording to the judge. */
export function reading(model: Model, h: H): Html {
  const { mic, listen } = model;
  const { band } = model.progress;
  const state = model.reading;
  const passage = Option.getOrNull(readyPassage(model.deck));
  const failed = model.deck.status === "Failed";
  const judging = Option.getOrNull(state.judging);
  const recording = (mic._tag === "Recording" || mic._tag === "Finishing") && mic.use === "reading" ? mic : null;
  const hearing = Option.isSome(listen.playing);
  const total = passage ? tokens(passage.text).length : 0;
  const problem = state.error || model.micError || listen.error;
  const press = tap(model.coarsePointer);

  return h.div([h.Class("screen"), h.DataAttribute("screen", "reading")], [
    h.header([h.Class("topbar")], [
      closeButton(h, Message.ClickedCloseReading()),
      recording || judging
        ? h.span([h.Class("level-label")], [bandTitle(band)])
        : h.button([h.Type("button"), h.Class("level-button"), h.AriaLabel(`Level: ${bandTitle(band)}. Change level`), h.OnClick(Message.ClickedLevel())], [
          h.span([], [bandTitle(band)]), icon(h, ChevronDown, 16),
        ]),
      recording
        ? h.div([h.Role("status"), h.AriaLabel(`Recording, ${plural(recording.seconds, "second")}`), h.Class("chip chip-fill tabular")], [h.span([h.Class("rec-dot")]), h.span([], [clock(recording.seconds)])])
        : judging || !passage
          ? h.span([h.Class("topbar-spacer")])
          : roundButton(h, { label: hearing ? "Stop the voice" : "Hear it read first", pressed: hearing, message: Message.ClickedListen({ kind: "voice" }) }, [
            hearing ? icon(h, Square, 14, { fill: "currentColor" }) : icon(h, Volume2, 18),
          ]),
    ]),

    h.main([h.Class("reading-main"), ...(recording ? [h.Style({ gap: "10px" })] : [])], [
      h.h1([h.Class("sr-only")], [judging ? "Checking your reading" : recording ? "Recording your reading" : "Read aloud"]),
      ...(judging && passage
        ? [
          h.span([h.Class("reading-head")], [h.span([], [`Your reading · ${plural(judging.seconds, "second")}`])]),
          h.p([h.Class("passage passage-dim")], [displayText(passage.text)]),
        ]
        : passage
          ? [
            h.div([h.Class("reading-head")], [
              h.span([], [byline(passage)]),
              recording
                ? h.span([h.Class("tabular")], [`${state.live.cursor} of ${total}`])
                : h.button([h.Type("button"), h.Class("link"), h.OnClick(Message.ClickedAnotherPassage())], ["Another"]),
            ]),
            ...when(recording, h.div([h.Role("img"), h.AriaLabel(`${state.live.cursor} of ${plural(total, "word")} read`), h.Class("progress")], [
              h.span([h.Style({ width: `${total ? (state.live.cursor / total) * 100 : 0}%` })]),
            ])),
            recording ? livePassage(h, passage.text, state.live) : h.p([h.Class("passage")], [displayText(passage.text)]),
          ]
          : [h.p([h.Role("status"), h.Class("passage passage-dim")], [failed ? "Couldn't load a passage." : "Finding a passage…"])]),
      ...when(failed && !passage, h.button([h.Type("button"), h.Class("btn btn-soft"), h.OnClick(Message.ClickedAnotherPassage())], ["Try another passage"])),
      ...when(state.notice, h.p([h.Role("status"), h.Class("notice")], [state.notice])),
      ...when(problem, h.p([h.Role("alert"), h.Class("notice")], [problem])),
    ]),

    judging
      ? h.keyed("footer")("judging", [h.Role("status"), h.Class("dock dock-judging")], [
        h.div([h.Class("row"), h.Style({ gap: "16px" })], [
          h.span([h.Class("listening"), h.AriaHidden(true)], LISTENING.map(([height, delay]) => h.span([h.Style({ height: `${height}px`, animationDelay: `${delay}s` })]))),
          h.div([h.Class("dock-text")], [
            h.span([h.Class("dock-title")], ["Listening to your reading…"]),
            h.span([h.Class("dock-sub")], ["Checking each word, then pace, phrasing and expression."]),
          ]),
        ]),
        h.button([h.Type("button"), h.Class("btn btn-text"), h.OnClick(Message.ClickedCancelJudging())], ["Cancel"]),
      ])
      : recording
        ? h.keyed("footer")("live", [h.Class("dock dock-live")], [
          h.div([h.Class("wave"), h.AriaHidden(true)], state.levels.map((level) =>
            level > 0.02 ? h.span([h.Style({ height: `${Math.max(4, Math.round(level * 30))}px` })]) : h.span([h.Class("quiet")]))),
          h.div([h.Class("row"), h.Style({ justifyContent: "space-between", gap: "16px" })], [
            h.div([h.Class("dock-text")], [h.span([h.Class("dock-title")], ["Recording"]), h.span([h.Class("dock-sub")], [`${press} when you reach the end`])]),
            h.button([h.Type("button"), h.Class("fab fab-stop"), h.AriaLabel("Stop recording"), h.OnClick(Message.ClickedStopRecording())], [h.span([])]),
          ]),
        ])
        : h.keyed("footer")("ready", [h.Class("dock dock-ready")], [
          h.div([h.Class("dock-text")], [h.span([h.Class("dock-title")], ["Ready when you are"]), h.span([h.Class("dock-sub")], [`${press} to record, then read aloud`])]),
          h.button([h.Type("button"), h.Class("fab"), h.AriaLabel("Start recording"), h.Disabled(!passage || mic._tag === "Starting"), h.OnClick(Message.ClickedRecord())], [icon(h, Mic, 24)]),
        ]),
  ]);
}
