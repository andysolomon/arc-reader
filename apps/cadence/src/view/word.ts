import type { Html } from "foldkit/html";
import { Check, Mic, Square, Volume2 } from "lucide";
import { CLEAN_TO_MASTER } from "@readaloud/practice/progress";
import { syllables } from "@readaloud/practice/wordInfo";
import { wordKey } from "@readaloud/practice/words";
import { Lookup, Message, type Model, type PracticeWord, type Practising } from "../model";
import { closeButton, icon, meter, sheet, when, type H } from "./ui";

const TAG = { warm: "tag tag-warm", accent: "tag tag-accent", plain: "tag" };

export const tag = (h: H, word: PracticeWord): Html => h.span([h.Class(TAG[word.tone])], [word.label]);

/** Clean reads toward mastering a word, out of three. */
export function cleanReads(model: Model, h: H, word: string): Html {
  const clean = model.progress.words[wordKey(word)]?.clean ?? 0;
  return meter(h, { value: clean, of: CLEAN_TO_MASTER, label: `${clean} of ${CLEAN_TO_MASTER} clean reads` });
}

/** "an·uh·MOS·i·tee", the stressed syllable in bold, then the IPA and the part of speech. */
const pronunciation = (h: H, lookup: Lookup): ReadonlyArray<Html> =>
  Lookup.match(lookup, {
    Loading: () => [h.p([h.Class("pron")], [h.span([h.Class("skeleton"), h.AriaHidden(true)])])],
    Failed: () => [],
    Done: ({ info: { respelling, ipa, partOfSpeech } }) => {
      if (!respelling && !ipa && !partOfSpeech) return [];
      const parts = respelling ? syllables(respelling) : [];
      const rest = [ipa, partOfSpeech].filter((t): t is string => !!t);
      return [h.p([h.Class("pron")], [
        ...when(parts.length > 0,
          h.span([h.Class("sr-only")], [`Say it: ${respelling}`]),
          h.span([h.AriaHidden(true), h.Class("say")], parts.map((s, i) => h.span([], [...when(i > 0, "·"), s.stressed ? h.strong([], [s.text.toUpperCase()]) : s.text]))),
        ),
        ...rest.map((t, i) => h.span([], [`${parts.length > 0 || i > 0 ? " · " : ""}${t}`])),
      ])];
    },
  });

/** What the word means here, and where it comes from. */
const about = (h: H, lookup: Lookup): ReadonlyArray<Html> =>
  Lookup.match(lookup, {
    Loading: () => [h.div([h.Class("about")], [h.p([h.Class("soft")], ["Looking up the word…"])])],
    Failed: ({ message }) => [h.div([h.Class("about")], [h.p([h.Class("soft")], [message])])],
    Done: ({ info: { meaning, root, rootMeaning, etymology } }) =>
      !meaning && !root && !etymology ? [] : [h.div([h.Class("about")], [
        ...when(meaning, h.div([], [h.h2([], ["Meaning here"]), h.p([], [meaning ?? ""])])),
        ...when(root || etymology, h.div([], [
          h.h2([], ["Comes from"]),
          ...when(root, h.p([], [h.em([], [root ?? ""]), ...when(rootMeaning, h.span([h.Class("soft")], [`, “${rootMeaning}”`]))])),
          ...when(etymology, h.p([], [etymology ?? ""])),
        ])),
      ])],
  });

/** The word, how to say it, Hear it and Try this word, then what it means. The body of the sheet and of the drill's card. */
export function wordBody(model: Model, practising: Practising, h: H): ReadonlyArray<Html> {
  const { word, attempt, speaking, lookup } = practising;
  const mic = model.mic._tag !== "Idle" && model.mic.use === "word" ? model.mic : null;
  const recording = mic?._tag === "Recording" || mic?._tag === "Finishing";
  const seconds = mic && mic._tag !== "Starting" ? mic.seconds : 0;
  const ok = attempt._tag === "Done" && attempt.ok;
  const tried = attempt._tag === "Done" || attempt._tag === "Failed";
  const busy = mic?._tag === "Starting" || mic?._tag === "Finishing" || attempt._tag === "Checking";
  const status = recording ? `Recording · ${seconds}s. Say just “${word.word}”, then stop.`
    : attempt._tag === "Checking" ? "Checking…"
    : attempt._tag === "Done" ? (attempt.ok ? "That's it. Counted as a clean read." : `It sounded like “${attempt.heard}”. Listen once more and try again.`)
    : attempt._tag === "Failed" ? attempt.message
    : model.micError || word.line;
  const action = recording ? "Stop" : tried ? "Try again" : "Try this word";

  return [
    h.div([h.Class("word-head")], [h.h1([h.Class("word")], [word.word]), ...pronunciation(h, lookup)]),
    h.p([h.Role("status"), h.Class(ok ? "status status-ok" : "status")], [...when(ok, icon(h, Check, 18)), h.span([], [status])]),
    h.div([h.Class("grid2 btn-pair")], [
      h.button([h.Type("button"), h.Class("btn btn-soft"), h.Disabled(speaking), h.OnClick(Message.ClickedHearWord())], [icon(h, Volume2, 18), h.span([], ["Hear it"])]),
      h.button([h.Type("button"), h.Class(tried && !recording ? "btn btn-soft" : "btn btn-primary"), h.Disabled(busy), h.OnClick(Message.ClickedTryWord())], [
        recording ? icon(h, Square, 15, { fill: "currentColor" }) : icon(h, Mic, 18),
        h.span([], [attempt._tag === "Checking" ? "Checking…" : action]),
      ]),
    ]),
    ...about(h, lookup),
  ];
}

/** A word's details in a sheet, from a marked word in the results or a row in Words. */
export const wordSheet = (model: Model, practising: Practising, h: H): Html =>
  sheet(h, `Practise ${practising.word.word}`, [
    h.div([h.Class("sheet-head")], [tag(h, practising.word), closeButton(h, Message.ClickedCloseSheet())]),
    ...wordBody(model, practising, h),
  ]);
