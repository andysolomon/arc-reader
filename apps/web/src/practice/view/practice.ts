/**
 * VIEW: the Practice screen, a pure function of the Model. Markup and classes are the React
 * screen's (src/components/practice before the move), so it looks the same.
 */
import { Option } from "effect";
import type { Html } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { ArrowRight, Check, ChevronRight, Mic, Play, Plus, RotateCcw, Square, UserRound, Volume2 } from "lucide";
import { EXPRESSION, PACE, PHRASING } from "@readaloud/practice/judge";
import type { WordResult } from "@readaloud/practice/hear";
import type { LiveState } from "@readaloud/practice/live";
import { isMarked } from "@readaloud/practice/marks";
import { CLEAN_TO_MASTER, NAME_MAX, currentStreak, mastered, readerList, toGo, type BankWord } from "@readaloud/practice/progress";
import { displayText, tokens, wordKey } from "@readaloud/practice/words";
import { Message, type Model, type Overlay, type Passage, type Result, type Screen } from "../model";
import { readyPassage } from "../update";
import { MARK, levelChip, levelMenu, levelPicker, meter, openTint, paceDots, passageCard, streakChip, titleRow } from "./parts";
import { HoldDialog, PlaceUnder, arrowBox, button, cn, icon, input, sectionLabel, when, type H } from "./ui";
import { wordPractice } from "./word";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const stopIcon = (h: H) => icon(h, Square, 14, { fill: "currentColor" });

// Start ---------------------------------------------------------------------------------------

const readerPicker = (model: Model, h: H): Html =>
  h.div([h.Class("flex items-center justify-between gap-3 rounded-panel border border-line bg-bg2 py-1.5 pl-4 pr-1.5")], [
    h.span([h.Class("flex min-w-0 items-center gap-2 text-[14px]")], [
      icon(h, UserRound, 16, { className: "shrink-0 text-fg2" }),
      h.span([h.Class("truncate")], ["Reading as ", h.span([h.Class("font-semibold")], [model.progress.readerName])]),
    ]),
    button(h, { size: "sm", variant: "ghost", onClick: Message.ClickedChangeReader() }, ["Change reader"]),
  ]);

/** The word's popover under its anchor: a marked word in the results, or a banked word's row. */
const wordPopover = (model: Model, h: H, anchor: string): Html =>
  model.overlay._tag === "Word" && model.overlay.anchor === anchor && Option.isSome(model.practising)
    ? h.keyed("div")(`popover-${anchor}`, [
      h.DataAttribute("popover", ""), h.OnMount(PlaceUnder({ anchorId: `practice-${anchor}` })),
      h.Role("dialog"), h.AriaLabel(`Practise “${model.practising.value.word.word}”`),
      h.Class("absolute z-20 rounded-panel border border-line bg-bg2 shadow-overlay animate-rise left-0 left-0 right-0 translate-x-0"),
    ], [wordPractice(model, model.practising.value, h)])
    : h.empty;

const bankRow = (model: Model, h: H, w: BankWord, last: boolean): Html => {
  const key = wordKey(w.word);
  const anchor = `bank-${key}`;
  const expanded = model.overlay._tag === "Word" && model.overlay.anchor === anchor;
  return h.keyed("button")(key, [
    h.Id(`practice-${anchor}`), h.Type("button"), h.AriaExpanded(expanded), h.OnClick(Message.ClickedBankWord({ key })),
    h.Class(cn("flex min-h-[62px] w-full items-center gap-3 px-4 py-2.5 text-left first:rounded-t-panel hover:bg-bg3", !last && "border-b border-line", last && "rounded-b-panel")),
  ], [
    h.span([h.Class("flex min-w-0 flex-1 flex-col")], [
      h.span([h.Class("truncate font-serif text-[17px]")], [w.word]),
      h.span([h.Class("text-[13px] text-fg2")], [w.missed === 1 ? "Missed once" : `Missed ${w.missed} times`]),
    ]),
    h.span([h.Role("img"), h.AriaLabel(`${w.clean} of ${CLEAN_TO_MASTER} clean reads`), h.Class("flex gap-1")],
      Array.from({ length: CLEAN_TO_MASTER }, (_, i) => h.span([h.Class(cn("h-1 w-3.5 rounded-full", i < w.clean ? "bg-accent" : "bg-line"))]))),
    icon(h, ChevronRight, 16, { className: "text-fg2" }),
  ]);
};

/** Words to practise, most-missed first, each opening the same popover as the results. */
function wordBank(model: Model, h: H): Html {
  const pending = toGo(model.progress.words);
  if (!pending.length) return h.empty;
  const done = mastered(model.progress.words);
  const shown = model.bankOpen ? pending : pending.slice(0, 3);
  const anchor = model.overlay._tag === "Word" ? model.overlay.anchor : "";
  return h.section([h.AriaLabel("Words to practise"), h.Class("flex flex-col gap-2")], [
    h.div([h.Class("flex items-center justify-between gap-3")], [
      sectionLabel(h, "Words to practise"),
      h.span([h.Class("text-[12px] text-fg2")], [`${pending.length} to go${done ? ` · ${done} mastered` : ""}`]),
    ]),
    h.div([h.Class("relative rounded-panel border border-line bg-bg2")], [
      ...shown.map((w, i) => bankRow(model, h, w, i === shown.length - 1 && pending.length <= 3)),
      ...when(pending.length > 3, h.button([h.Type("button"), h.OnClick(Message.ClickedShowAllWords()), h.Class("h-[46px] w-full rounded-b-panel text-[13px] text-fg2 hover:bg-bg3")],
        [model.bankOpen ? "Show fewer" : `Show all ${pending.length} words`])),
      ...when(anchor.startsWith("bank-"), wordPopover(model, h, anchor)),
    ]),
    button(h, { variant: "secondary", size: "lg", className: "w-full", leading: icon(h, Mic, 16), onClick: Message.ClickedPractiseBank() }, ["Practise my words"]),
  ]);
}

const start = (model: Model, h: H): ReadonlyArray<Html | string> => [
  titleRow(h, streakChip(h, currentStreak(model.progress, model.today)), false),
  h.p([h.Class("m-0 text-fg2")], ["Read a passage aloud. Each word is checked, along with your pace, phrasing and expression."]),
  readerPicker(model, h),
  h.div([h.Class("flex flex-col gap-2")], [sectionLabel(h, "Level", [h.Id("practice-level")]), levelPicker(h, model.progress.band)]),
  button(h, { variant: "primary", size: "xl", className: "w-full justify-between", trailing: arrowBox(h, ArrowRight), onClick: Message.ClickedStartReading() }, ["Start reading"]),
  wordBank(model, h),
];

// Reading -------------------------------------------------------------------------------------

/** The passage while it is read: words dim as the reader gets to them, and a skipped or misread word is marked. */
const livePassage = (h: H, text: string, live: LiveState): Html =>
  h.p([h.Class("m-0 font-serif text-lg leading-relaxed"), h.DataAttribute("live-cursor", String(live.cursor))], tokens(text).flatMap((t, i) => {
    const space = i && t.space ? [" "] : [];
    const verdict = live.words[i]?.verdict;
    const read = i < live.cursor;
    const dim = read ? [h.Class("text-fg2")] : [];
    if (verdict === "mispronounced" || verdict === "substituted" || verdict === "skipped") {
      return [...space, h.span(dim, [t.pre]), h.span([h.DataAttribute("live-mark", verdict), h.Class(MARK[verdict].className)], [t.word]), h.span(dim, [t.post])];
    }
    return [...space, h.span([...(read ? [h.DataAttribute("read", "true")] : []), h.Class(cn("transition-colors duration-base", read && "text-fg2"))], [`${t.pre}${t.word}${t.post}`])];
  }));

const errorNotice = (h: H, error: string): Html => (error ? h.p([h.Role("alert"), h.Class("rounded-control border border-line bg-bg3 p-3 text-sm text-danger")], [error]) : h.empty);

/** The status row and the big record / stop button under the passage. */
function recorderControls(model: Model, h: H, ready: boolean): Html {
  const { mic } = model;
  const recording = (mic._tag === "Recording" || mic._tag === "Finishing") && mic.use === "reading" ? mic : null;
  return h.div([h.Class("flex flex-col gap-3")], [
    ...when(recording, h.div([h.Class("flex h-6 items-center gap-3")], [
      h.span([h.AriaHidden(true), h.Class("size-2 shrink-0 rounded-full bg-danger")]),
      h.span([h.Role("status"), h.Class("tabular text-sm text-fg2")], [`Recording · ${recording?.seconds ?? 0}s`]),
      h.span([h.AriaHidden(true), h.Class("ml-auto flex h-[22px] items-center gap-[3px] text-accent")],
        model.reading.levels.map((level) => h.i([h.Class("block w-[3px] rounded-[4px] bg-current"), h.Style({ height: `${Math.round(5 + level * 17)}px` })]))),
    ])),
    button(h, {
      variant: "primary", size: "xl", className: "w-full !pr-[22px]", loading: mic._tag === "Starting" && mic.use === "reading", disabled: !ready && !recording,
      leading: recording ? icon(h, Square, 16, { fill: "currentColor" }) : icon(h, Mic, 18),
      onClick: recording ? Message.ClickedStopRecording() : Message.ClickedRecord(),
    }, [recording ? "Stop recording" : "Record"]),
  ]);
}

function reading(model: Model, h: H): ReadonlyArray<Html | string> {
  const { mic, deck, listen } = model;
  const passage = Option.getOrNull(readyPassage(deck));
  const loading = deck.status === "Loading";
  const recording = mic._tag !== "Idle" && mic.use === "reading" && mic._tag !== "Starting";
  const busy = mic._tag !== "Idle" && mic.use === "reading";
  const playing = Option.getOrNull(listen.playing);
  return [
    titleRow(h, levelMenu(h, model.progress.band, model.overlay._tag === "LevelMenu"), true),
    passageCard(h, {
      head: "Read this aloud",
      passage,
      action: h.div([h.Class("flex items-center gap-1")], [
        ...when(passage, button(h, {
          size: "sm", variant: "ghost", disabled: busy, pressed: !!playing,
          leading: playing ? stopIcon(h) : icon(h, Volume2, 15), onClick: Message.ClickedHearPassage(),
        }, [playing ? (playing.ready ? "Stop" : "Preparing…") : "Listen"])),
        button(h, { size: "sm", variant: "ghost", loading, disabled: recording, onClick: Message.ClickedAnotherPassage() }, ["Another passage"]),
      ]),
    }, [
      passage
        ? recording ? livePassage(h, passage.text, model.reading.live) : h.p([h.Class("m-0 font-serif text-lg leading-relaxed")], [displayText(passage.text)])
        : h.p([h.Role("status"), h.Class("m-0 text-sm text-fg2")], [deck.status === "Failed" ? "Couldn't load a passage. Try another." : "Finding a passage…"]),
    ]),
    ...when(model.reading.notice, h.p([h.Role("status"), h.Class("m-0 rounded-control border border-line bg-bg2 p-3 text-sm text-fg2")], [model.reading.notice])),
    errorNotice(h, model.reading.error || model.micError || listen.error),
    recorderControls(model, h, !!passage),
  ];
}

// Judging -------------------------------------------------------------------------------------

const judgingPanel = (h: H): Html =>
  h.div([h.Role("status"), h.Class("flex items-center gap-3.5 rounded-panel border border-line bg-bg2 py-3.5 pl-4 pr-2")], [
    h.span([h.Class("listening-bars shrink-0"), h.DataAttribute("active", "true"), h.AriaHidden(true)], [h.i([]), h.i([]), h.i([]), h.i([])]),
    h.div([h.Class("flex min-w-0 flex-1 flex-col gap-2")], [
      h.span([h.Class("text-[15px]")], ["Listening to your reading…"]),
      h.span([h.Class("summary-processing-track !ml-0 !w-full"), h.AriaHidden(true)], [h.i([])]),
      h.span([h.Class("text-[13px] text-fg2")], ["Checking each word, then pace, phrasing and expression."]),
    ]),
    h.button([h.Type("button"), h.OnClick(Message.ClickedCancelJudging()), h.Class("h-11 shrink-0 rounded-control px-3 text-[13px] text-fg2 hover:bg-bg3 hover:text-fg")], ["Cancel"]),
  ]);

const judging = (model: Model, h: H, seconds: number, passage: Passage): ReadonlyArray<Html> => [
  titleRow(h, levelChip(h, model.progress.band), true),
  passageCard(h, { head: `Your reading · ${plural(seconds, "second")}`, passage }, [h.p([h.Class("m-0 font-serif text-lg leading-relaxed text-fg2")], [displayText(passage.text)])]),
  judgingPanel(h),
];

// Results -------------------------------------------------------------------------------------

/** The passage with each word's verdict marked; a marked word is a button that opens its popover under the word's line. */
function markedPassage(model: Model, h: H, words: ReadonlyArray<WordResult>): Html {
  const anchor = model.overlay._tag === "Word" ? model.overlay.anchor : "";
  return h.div([h.Class("relative")], [
    h.p([h.Class("m-0 font-serif text-lg leading-relaxed"), h.DataAttribute("dismiss-plain", "")], words.flatMap((w, i) => {
      const space = i && w.space ? [" "] : [];
      if (!isMarked(w.verdict)) return [...space, `${w.pre}${w.word}${w.post}`];
      const expanded = anchor === `mark-${w.index}`;
      // Kept with its punctuation on one line: a button is a place the line may otherwise break.
      return [...space, h.span([h.Class("whitespace-nowrap")], [
        ...when(w.pre, w.pre),
        h.button([
          h.Id(`practice-mark-${w.index}`), h.Type("button"), h.AriaLabel(`${w.word}: ${MARK[w.verdict].label.toLowerCase()}`), h.AriaExpanded(expanded),
          h.OnClick(Message.ClickedMarkedWord({ index: w.index })),
          h.Class(cn("cursor-pointer [font:inherit]", MARK[w.verdict].className, expanded && "rounded-[4px]")),
          ...(expanded ? [h.Style({ background: openTint(w.verdict) })] : []),
        ], [w.word]),
        ...when(w.post, w.post),
      ])];
    })),
    ...when(anchor.startsWith("mark-"), wordPopover(model, h, anchor)),
  ]);
}

/** The key under the passage: a sample word in each mark's style. */
const markKey = (h: H): Html =>
  h.div([h.Class("grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line pt-3 text-[12px] text-fg2")], (["mispronounced", "substituted", "skipped", "unsure"] as const).map((v) =>
    h.div([h.Class("flex items-center gap-2")], [
      h.span([h.AriaHidden(true), h.Class(cn("font-serif text-[13px]", v === "unsure" && "text-fg", MARK[v].className))], ["word"]),
      h.span([], [MARK[v].key]),
    ])));

/** The reader's own take, and the passage in the chosen voice, to compare. */
function listenPanel(model: Model, h: H): Html {
  const playing = Option.getOrNull(model.listen.playing);
  const mine = playing?.sound._tag === "Mine";
  const voice = playing?.sound._tag === "Voice";
  return h.section([h.AriaLabel("Listen"), h.Class("flex flex-col gap-2")], [
    h.div([h.Class("grid grid-cols-2 gap-2.5")], [
      button(h, { variant: "secondary", size: "lg", pressed: mine, leading: mine ? stopIcon(h) : icon(h, Play, 16), onClick: Message.ClickedListen({ kind: "mine" }) }, [mine ? "Stop" : "Your reading"]),
      button(h, { variant: "secondary", size: "lg", pressed: voice, leading: voice ? stopIcon(h) : icon(h, Volume2, 16), onClick: Message.ClickedListen({ kind: "voice" }) },
        [voice ? (playing?.ready ? "Stop" : "Preparing…") : "Hear it read"]),
    ]),
    ...when(model.listen.error, h.p([h.Role("alert"), h.Class("m-0 text-[13px] text-fg2")], [model.listen.error])),
  ]);
}

const cap = (s: string) => (s[0] ?? "").toUpperCase() + s.slice(1);

const scoreRow = (h: H, title: string, detail: string, gauge: Html, last: boolean): Html =>
  h.div([h.Class(`flex items-center justify-between gap-4 px-4 py-3.5 ${last ? "" : "border-b border-line"}`)], [
    h.div([h.Class("flex flex-col")], [h.span([h.Class("text-[15px]")], [title]), h.span([h.Class("text-[13px] text-fg2")], [detail])]),
    gauge,
  ]);

function scorePanel(h: H, { score, judgement, speech }: Result): Html {
  const prosody = judgement.prosody;
  const note = score.unsure === 1
    ? "One word was unclear in the recording, so it isn't counted against you. Tap it to try again."
    : score.unsure > 1 ? `${score.unsure} words were unclear in the recording, so they aren't counted against you. Tap one to try again.` : "";
  const figure = (label: string, value: string, under: string, divided: boolean) =>
    h.div([h.Class(cn("flex flex-col gap-0.5 px-4 py-3.5", divided && "border-r border-line"))], [
      h.span([h.Class("text-[13px] text-fg2")], [label]),
      h.span([h.Class("tabular font-serif text-[30px] font-medium leading-tight")], [value]),
      h.span([h.Class("text-[12px] text-fg2")], [under]),
    ]);
  return h.section([h.AriaLabel("Score"), h.Class("flex flex-col rounded-panel border border-line bg-bg2")], [
    h.div([h.Class("grid grid-cols-2 border-b border-line")], [
      figure("Accuracy", `${score.accuracy}%`, `${score.correct} of ${score.counted} words`, true),
      figure("Words correct / min", String(score.wcpm), `${Math.round(speech)} s of speech`, false),
    ]),
    ...(prosody
      ? [
        scoreRow(h, "Phrasing", `Level ${prosody.phrasing} of ${PHRASING.length} · ${PHRASING[prosody.phrasing - 1]}`, meter(h, prosody.phrasing, PHRASING.length), false),
        scoreRow(h, "Expression", `Level ${prosody.expression} of ${EXPRESSION.length} · ${EXPRESSION[prosody.expression - 1]}`, meter(h, prosody.expression, EXPRESSION.length), false),
        scoreRow(h, "Pace", cap(PACE[prosody.pace - 1] ?? ""), paceDots(h, prosody.pace), !note),
      ]
      : [h.p([h.Role("status"), h.Class(`m-0 px-4 py-3.5 text-[13px] text-fg2 ${note ? "border-b border-line" : ""}`)], [
        "Phrasing, expression and pace weren't checked this time. ",
        ...(judgement.prosodyIssue === "no-key"
          ? ["Add a Gemini API key in ", h.a([h.Href("/settings"), h.Class("underline"), h.OnClick(Message.ClickedSettings(), { defaultAction: "Prevent" })], ["Settings"]), " to check them."]
          : [judgement.prosodyIssue ?? ""]),
      ])]),
    ...when(note, h.p([h.Class("m-0 px-4 py-3.5 text-[13px] text-fg2")], [note])),
  ]);
}

function results(model: Model, h: H, result: Result): ReadonlyArray<Html> {
  const missed = result.score.missed.length;
  return [
    titleRow(h, levelMenu(h, model.progress.band, model.overlay._tag === "LevelMenu"), true),
    h.div([], [
      h.p([h.Class("m-0 font-serif text-[19px] leading-[1.4]")], [result.phrase]),
      h.p([h.Class("m-0 text-[13px] text-fg2")], [`+${result.score.points} points · day ${result.streakDay} of your streak`]),
    ]),
    passageCard(h, { head: "Your reading · tap a marked word", passage: result.passage, footer: markKey(h) }, [markedPassage(model, h, result.judgement.words)]),
    listenPanel(model, h),
    scorePanel(h, result),
    h.div([h.Class("flex flex-col gap-2.5")], [
      button(h, { variant: "primary", size: "xl", className: "w-full justify-between", trailing: arrowBox(h, ArrowRight), onClick: Message.ClickedNextPassage() }, ["Next passage"]),
      h.div([h.Class("grid grid-cols-2 gap-2.5")], [
        button(h, { variant: "secondary", size: "lg", leading: icon(h, RotateCcw, 16), onClick: Message.ClickedReadAgain() }, ["Read again"]),
        ...when(missed > 0, button(h, { variant: "secondary", size: "lg", leading: icon(h, Mic, 16), onClick: Message.ClickedPractiseMissed() }, [`Practise ${plural(missed, "word")}`])),
      ]),
    ]),
  ];
}

// Drill ---------------------------------------------------------------------------------------

function drill(model: Model, h: H, { words, index }: Extract<Screen, { _tag: "Drill" }>): ReadonlyArray<Html> {
  const practising = Option.getOrNull(model.practising);
  const last = index >= words.length - 1;
  return [
    titleRow(h, levelChip(h, model.progress.band), true),
    ...(practising
      ? [
        h.div([], [
          h.p([h.Class("m-0 font-serif text-[19px] leading-[1.4]")], ["Practise your words"]),
          h.p([h.Role("status"), h.Class("m-0 text-[13px] text-fg2")], [`Word ${index + 1} of ${words.length} · listen, then say just the word`]),
        ]),
        // Keyed by the word shown, so each word starts from a clean card.
        h.keyed("section")(`drill-${practising.id}`, [h.AriaLabel("Word to practise"), h.Class("rounded-panel border border-line bg-bg2")], [wordPractice(model, practising, h)]),
        h.div([h.Class("flex flex-col gap-2.5")], [
          button(h, { variant: "primary", size: "xl", className: "w-full justify-between", trailing: arrowBox(h, ArrowRight), onClick: Message.ClickedDrillNext() }, [last ? "Finish" : "Next word"]),
          h.div([h.Class("grid grid-cols-2 gap-2.5")], [
            button(h, { variant: "secondary", size: "lg", disabled: index === 0, onClick: Message.ClickedDrillPrevious() }, ["Previous word"]),
            button(h, { variant: "secondary", size: "lg", onClick: Message.ClickedStopDrill() }, ["Stop practising"]),
          ]),
        ]),
      ]
      : []),
  ];
}

// Readers -------------------------------------------------------------------------------------

/** Switch, add, rename or remove the readers sharing this browser. */
function readersDialog(model: Model, h: H, state: Extract<Overlay, { _tag: "Readers" }>): Html {
  const { progress, today } = model;
  const list = readerList(progress);
  const renaming = Option.getOrNull(state.renaming);
  const confirming = Option.getOrNull(state.confirming);
  return h.keyed("div")("readers", [h.DataAttribute("backdrop", ""), h.OnMount(HoldDialog()), h.Class("fixed inset-0 z-40 grid place-items-center bg-black/40 animate-fadein")], [
    h.div([
      h.Role("dialog"), h.AriaModal(true), h.AriaLabel("Readers"), h.Tabindex(-1),
      h.Class("flex w-[min(520px,calc(100%-48px))] flex-col gap-4 rounded-card border border-line bg-bg2 p-6 shadow-overlay animate-rise outline-none"),
    ], [
      h.div([h.Class("flex items-center justify-between")], [h.div([h.Class("font-serif text-[20px]")], ["Readers"]), h.span([h.Class("text-[12px] text-fg2")], [""])]),
      h.p([h.Class("m-0 text-[13px] text-fg2")], ["Each reader keeps their own level, streak, points and words to practise in this browser."]),
      h.div([h.Role("radiogroup"), h.AriaLabel("Reader"), h.Class("flex flex-col rounded-panel border border-line")], list.map((r, i) => {
        const current = r.id === progress.readerId;
        const days = currentStreak({ streak: r.streak }, today);
        return h.keyed("div")(r.id, [h.Class(cn("flex items-center gap-2 px-3 py-2", i < list.length - 1 && "border-b border-line"))], [
          h.button([h.Type("button"), h.Role("radio"), h.AriaChecked(current), h.OnClick(Message.PickedReader({ id: r.id })), h.Class("flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left")], [
            h.span([h.Class(cn("grid size-5 shrink-0 place-items-center rounded-full border", current ? "border-accent bg-accent text-accent-fg" : "border-line"))], when(current, icon(h, Check, 12))),
            h.span([h.Class("flex min-w-0 flex-col")], [
              h.span([h.Class("truncate text-[15px]")], [r.name]),
              h.span([h.Class("text-[12px] text-fg2")], [`${days ? `${days}-day streak · ` : ""}${r.points} points`]),
            ]),
          ]),
          current
            ? button(h, { size: "sm", variant: "ghost", onClick: Message.ClickedRename() }, ["Rename"])
            : button(h, { size: "sm", variant: confirming === r.id ? "danger" : "ghost", onClick: Message.ClickedRemoveReader({ id: r.id }) }, [confirming === r.id ? "Remove?" : "Remove"]),
        ]);
      })),
      ...when(renaming !== null, h.form([h.Class("flex gap-2"), h.OnSubmit(Message.SubmittedRename())], [
        input(h, "min-w-0 flex-1 text-base", [h.Id("practice-reader-rename"), h.AriaLabel("Reader's name"), h.Maxlength(NAME_MAX), h.Value(renaming ?? ""), h.OnInput((name) => Message.ChangedRename({ name }))]),
        button(h, { type: "submit", size: "md", disabled: !renaming?.trim() }, ["Save"]),
      ])),
      h.form([h.Class("flex gap-2"), h.OnSubmit(Message.SubmittedNewReader())], [
        input(h, "min-w-0 flex-1 text-base", [h.AriaLabel("New reader's name"), h.Placeholder("Add a reader"), h.Maxlength(NAME_MAX), h.Value(state.adding), h.OnInput((name) => Message.ChangedNewReader({ name }))]),
        button(h, { type: "submit", size: "md", leading: icon(h, Plus, 16), disabled: !state.adding.trim() || Option.isNone(state.newId) }, ["Add"]),
      ]),
    ]),
  ]);
}

// The screen ----------------------------------------------------------------------------------

const body = (model: Model, h: H): ReadonlyArray<Html | string> =>
  ({
    Start: () => start(model, h),
    Reading: () => reading(model, h),
    Judging: () => {
      const passage = Option.getOrNull(model.deck.passage);
      return model.screen._tag === "Judging" && passage ? judging(model, h, model.screen.seconds, passage) : [];
    },
    Results: () => (model.screen._tag === "Results" ? results(model, h, model.screen.result) : []),
    Drill: () => (model.screen._tag === "Drill" ? drill(model, h, model.screen) : []),
  })[model.screen._tag]();

/** The whole screen, as the shell embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html =>
  h.section([h.DataAttribute("screen", "practice"), h.Class("min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-40 sm:px-10 sm:pt-10 animate-fadein")], [
    // Keyed by what fills the screen, so each one is built fresh rather than patched from the last.
    h.keyed("div")(model.screen._tag, [h.Class("mx-auto flex max-w-[720px] flex-col gap-4")], body(model, h)),
    model.overlay._tag === "Readers" ? readersDialog(model, h, model.overlay) : h.empty,
  ]));
