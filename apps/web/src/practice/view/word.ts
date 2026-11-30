/** A word to practise: how to say it, Hear it and Try this word, and what it means. In a popover, or on the drill's card. */
import type { Html } from "foldkit/html";
import { Mic, Square, Volume2 } from "lucide";
import { syllables } from "@readaloud/practice/wordInfo";
import { Lookup, type Model, type Practising } from "../model";
import { Message } from "../model";
import { LABEL_CLASS } from "./parts";
import { button, cn, icon, when, type H } from "./ui";

const HEADING = "m-0 text-[11px] uppercase tracking-[.08em] text-fg3";

/** "an·uh·MOS·i·tee", the stressed syllable in bold, then the IPA and the part of speech. */
const pronunciation = (h: H, lookup: Lookup): Html =>
  Lookup.match(lookup, {
    Loading: () => h.span([h.AriaHidden(true), h.Class("block h-4 w-40 animate-pulse rounded-[4px] bg-line motion-reduce:animate-none")]),
    Failed: () => h.empty,
    Done: ({ info: { respelling, ipa, partOfSpeech } }) => {
      if (!respelling && !ipa && !partOfSpeech) return h.empty;
      const parts = respelling ? syllables(respelling) : [];
      return h.p([h.Class("m-0 text-[13px] text-fg2")], [
        ...when(parts.length > 0,
          h.span([h.Class("sr-only")], [`Say it: ${respelling}`]),
          h.span([h.AriaHidden(true), h.Class("text-fg")], parts.map((s, i) => h.span([], [...when(i > 0, h.span([h.Class("text-fg3")], ["·"])), s.stressed ? h.b([h.Class("font-semibold")], [s.text]) : s.text]))),
        ),
        ...[ipa, partOfSpeech].filter((t): t is string => !!t).map((t, i) => h.span([], [`${parts.length > 0 || i > 0 ? " · " : ""}${t}`])),
      ]);
    },
  });

/** What the word means here, and where it comes from. */
const meaning = (h: H, lookup: Lookup): Html =>
  Lookup.match(lookup, {
    Loading: () => h.div([h.Class("flex flex-col gap-1.5 border-t border-line pt-3")], [h.p([h.Class("m-0 text-[13px] text-fg2")], ["Looking up the word…"])]),
    Failed: ({ message }) => h.p([h.Class("m-0 border-t border-line pt-3 text-[13px] text-fg2")], [message]),
    Done: ({ info: { meaning: sense, root, rootMeaning, etymology } }) =>
      !sense && !root && !etymology ? h.empty : h.div([h.Class("flex flex-col gap-2.5 border-t border-line pt-3 text-[13px]")], [
        ...when(sense, h.div([h.Class("flex flex-col gap-0.5")], [h.h3([h.Class(HEADING)], ["Meaning"]), h.p([h.Class("m-0 text-fg")], [sense ?? ""])])),
        ...when(root || etymology, h.div([h.Class("flex flex-col gap-0.5")], [
          h.h3([h.Class(HEADING)], ["Comes from"]),
          ...when(root, h.p([h.Class("m-0 text-fg")], [root ?? "", ...when(rootMeaning, h.span([h.Class("text-fg2")], [`, “${rootMeaning}”`]))])),
          ...when(etymology, h.p([h.Class("m-0 text-fg2")], [etymology ?? ""])),
        ])),
      ]),
  });

/** The word's body: the word and its label, how to say it, a line of help, the two buttons, then its meaning. */
export function wordPractice(model: Model, practising: Practising, h: H): Html {
  const { word, attempt, speaking, lookup } = practising;
  const mic = model.mic._tag !== "Idle" && model.mic.use === "word" ? model.mic : null;
  const recording = mic?._tag === "Recording" || mic?._tag === "Finishing";
  const seconds = mic && mic._tag !== "Starting" ? mic.seconds : 0;
  const ok = attempt._tag === "Done" && attempt.ok;
  const tried = attempt._tag === "Done" || attempt._tag === "Failed";
  const busy = mic?._tag === "Starting" || attempt._tag === "Checking";
  const status = recording ? `Recording · ${seconds}s. Say just “${word.word}”, then stop.`
    : attempt._tag === "Checking" ? "Checking…"
    : attempt._tag === "Done" ? (attempt.ok ? "That's it. Counted as a clean read." : `It sounded like “${attempt.heard}”. Listen once more and try again.`)
    : attempt._tag === "Failed" ? attempt.message
    : model.micError || word.line;
  return h.div([h.Class("flex flex-col gap-3 p-3.5")], [
    h.div([h.Class("flex flex-col gap-1")], [
      h.div([h.Class("flex items-baseline justify-between gap-3")], [
        h.span([h.Class("font-serif text-[22px] font-medium")], [word.word]),
        h.span([h.Class(cn("text-[12px]", LABEL_CLASS[word.tone]))], [word.label]),
      ]),
      pronunciation(h, lookup),
    ]),
    h.p([h.Role("status"), h.Class(cn("m-0 text-[13px]", ok ? "text-fg" : "text-fg2"))], [status]),
    h.div([h.Class("grid grid-cols-2 gap-2.5")], [
      button(h, { variant: "secondary", size: "lg", className: "!h-11 !bg-bg", loading: speaking, leading: icon(h, Volume2, 16), onClick: Message.ClickedHearWord() }, ["Hear it"]),
      button(h, { variant: "primary", size: "lg", className: "!h-11", loading: busy, leading: recording ? icon(h, Square, 14, { fill: "currentColor" }) : icon(h, Mic, 16), onClick: Message.ClickedTryWord() },
        [recording ? "Stop" : tried ? "Try again" : "Try this word"]),
    ]),
    meaning(h, lookup),
  ]);
}
