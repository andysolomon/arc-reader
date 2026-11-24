/**
 * UPDATE and INIT. Pure: the only place the Practice screen's state changes. No clock, no
 * randomness, no requests; each of those is a Command whose answer comes back as a Message.
 *
 * Answers carry a number (a load, a take, a word's id), and one whose number is no longer the
 * Model's is dropped. That is how Back or Cancel "stops" work already on its way back.
 */
import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import type { Band } from "@readaloud/practice/bands";
import { deal as dealDeck, emptyDeck, failed, loaded, readyPassage, stopWaiting } from "@readaloud/practice/deck";
import { LIVE_START, advanceLive, type LiveState } from "@readaloud/practice/live";
import { isMarked, markLine, missedLabel, MARK_TEXT, type Marked } from "@readaloud/practice/marks";
import type { MicService } from "@readaloud/practice/mic";
import { addReader, applyRound, applyWordAttempt, fromStored, removeReader, renameReader, switchTo, toGo } from "@readaloud/practice/progress";
import type { WordResult } from "@readaloud/practice/hear";
import { sentenceAround } from "@readaloud/practice/wordInfo";
import { tokens } from "@readaloud/practice/words";
import { FinishRecording, FocusField, JudgeReading, JudgeWord, LoadPassage, LookUpWord, MintReaderId, Navigate, SaveProgress, SpeakWord, StopPlayback } from "./commands";
import { Attempt, Lookup, Message, Mic, Overlay, Screen, Sound, type Deck, type Flags, type Model, type PracticeWord, type Practising, type Progress, type Result } from "./model";

type Return = Update.Return<Model, Message, MicService>;
type Commands = Update.Commands<Message, MicService>;

/** Bars in the level meter while a take is recorded. */
export const METER_BARS = 20;

const OFF_SCRIPT = "That recording didn't match the passage, so it wasn't scored. Read the passage aloud, then stop.";
const BANK_LINE = "Listen to it, then try just this word.";

export { readyPassage };

const deal = (deck: Deck, band: Band): [Deck, Commands] => dealDeck(deck, band, LoadPassage);

// Words to practise ---------------------------------------------------------------------------

/** A mark's colour, named by tone: mispronounced is the accent, a different word the swap colour, the rest plain. */
const toneOf = (verdict: Marked): PracticeWord["tone"] => (verdict === "mispronounced" ? "warm" : verdict === "substituted" ? "accent" : "plain");

/** A marked word from the results, with the sentence it was read in. */
export const markedWord = (words: ReadonlyArray<WordResult>, w: WordResult): PracticeWord => {
  const verdict = w.verdict as Marked;
  return { word: w.word, label: MARK_TEXT[verdict].label, tone: toneOf(verdict), line: markLine(verdict, w.heard), sentence: sentenceAround([...words], w.index) };
};

/** A word from the bank. */
export const bankWord = (w: { word: string; missed: number }): PracticeWord => ({ word: w.word, label: missedLabel(w.missed), tone: "plain", line: BANK_LINE });

// Pieces of the Model -------------------------------------------------------------------------

const freshReading: Model["reading"] = { error: "", notice: "", live: LIVE_START, levels: Array<number>(METER_BARS).fill(0) };

const silent = (model: Model): Model => modifyFields(model, { listen: (listen) => ({ ...listen, playing: Option.none(), error: "" }) });

const save = (progress: Progress): Commands => [SaveProgress({ progress })];

const withDeck = (model: Model, [deck, commands]: [Deck, Commands]): [Model, Commands] => [modifyFields(model, { deck: () => deck }), commands];

/** Stop was pressed: the take is being closed into a recording. */
const finishing = ({ take, use, seconds }: Extract<Mic, { _tag: "Recording" }>): Mic => Mic.Finishing({ take, use, seconds });

/** Show a word for practice: nothing tried yet, and its meaning looked up. */
const practise = (model: Model, word: PracticeWord): [Model, Commands] => {
  const id = model.practised + 1;
  return [
    modifyFields(model, {
      practised: () => id,
      practising: () => Option.some({ id, word, attempt: Attempt.Idle(), speaking: false, lookup: Lookup.Loading() }),
      mic: (mic) => (mic._tag !== "Idle" && mic.use === "word" ? Mic.Idle() : mic),
      micError: () => "",
    }),
    [LookUpWord({ id, word: word.word, sentence: word.sentence })],
  ];
};

/** The overlay closes; a word being practised in it is put away, and a take of it dropped. */
const closeOverlay = (model: Model): Model =>
  modifyFields(model, {
    overlay: () => Overlay.Closed(),
    practising: (practising) => (model.overlay._tag === "Word" ? Option.none() : practising),
    mic: (mic) => (model.overlay._tag === "Word" && mic._tag !== "Idle" && mic.use === "word" ? Mic.Idle() : mic),
  });

/**
 * Another screen: no overlay, nothing playing, the microphone off and no messages. A judge
 * still listening to a take is told to stop.
 */
const show = (model: Model, screen: Screen, more: Commands = []): Return => {
  const judging = model.screen._tag === "Judging";
  return {
    model: modifyFields(silent(model), {
      screen: () => screen,
      overlay: () => Overlay.Closed(),
      practising: () => Option.none(),
      mic: () => Mic.Idle(),
      micError: () => "",
      reading: () => freshReading,
    }),
    commands: [StopPlayback(), ...(judging ? [JudgeReading.Interrupt(() => Message.CompletedCancelJudgeReading())] : []), ...more],
  };
};

/** A passage at `band` (it may already be here), on the reading screen. */
const readNew = (model: Model, band: Band): Return => {
  const [dealt, load] = withDeck(model, deal(model.deck, band));
  return show(dealt, Screen.Reading(), load);
};

/** The drill's word at `index`. */
const drill = (model: Model, words: ReadonlyArray<PracticeWord>, index: number, back: Option.Option<Result>): Return => {
  const word = words[index];
  if (!word) return { model };
  const shown = model.screen._tag === "Drill"
    ? { model: modifyFields(model, { screen: () => Screen.Drill({ words, index, back }) }), commands: [StopPlayback()] }
    : show(model, Screen.Drill({ words, index, back }));
  const [practising, lookUp] = practise(shown.model, word);
  return { model: practising, commands: [...(shown.commands ?? []), ...lookUp] };
};

/** Where a drill ends: the results it began from, or the start. */
const afterDrill = (back: Option.Option<Result>): Screen => Option.match(back, { onNone: () => Screen.Start(), onSome: (result) => Screen.Results({ result }) });

const practisingId = (model: Model, id: number) => Option.filter(model.practising, (p) => p.id === id);
const setPractising = (model: Model, f: (practising: Practising) => Practising): Model =>
  modifyFields(model, { practising: (practising) => Option.map(practising, f) });

/** The Readers dialog's fields, to change one of them. */
const readers = (overlay: Overlay) => {
  if (overlay._tag !== "Readers") throw new Error("The Readers dialog is not open.");
  const { adding, renaming, confirming, newId } = overlay;
  return { adding, renaming, confirming, newId };
};

// UPDATE --------------------------------------------------------------------------------------

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    // Getting around
    ClickedStartReading: () => readNew(model, model.progress.band),

    // Back to Practice's start, which keeps the passage on the table and drops a load still out.
    ClickedBack: () => show(modifyFields(model, { deck: stopWaiting }), Screen.Start()),

    ClickedReadAgain: () => show(model, Screen.Reading()),

    ClickedNextPassage: () => readNew(model, model.progress.band),

    ClickedSettings: () => ({ model, commands: [Navigate({ path: "/settings" })] }),

    // The level and the passage
    PickedBand: ({ band }) => {
      const progress = { ...model.progress, band };
      return { model: modifyFields(model, { progress: () => progress }), commands: save(progress) };
    },

    ClickedLevelMenu: () => ({ model: modifyFields(model, { overlay: () => (model.overlay._tag === "LevelMenu" ? Overlay.Closed() : Overlay.LevelMenu()) }) }),

    // Choosing another level brings a passage at it, straight away.
    PickedLevelFromMenu: ({ band }) => {
      const closed = modifyFields(model, { overlay: () => Overlay.Closed() });
      if (band === model.progress.band) return { model: closed };
      const progress = { ...model.progress, band };
      const next = readNew(modifyFields(closed, { progress: () => progress }), band);
      return { model: next.model, commands: [...save(progress), ...(next.commands ?? [])] };
    },

    ClickedAnotherPassage: () => {
      if (model.deck.status === "Loading" || model.mic._tag !== "Idle") return { model };
      const [dealt, load] = withDeck(silent(model), deal(model.deck, model.progress.band));
      return { model: modifyFields(dealt, { reading: (reading) => ({ ...reading, error: "", notice: "" }) }), commands: load };
    },

    // "Listen" in the passage's head: the passage in the reader's voice, once, before trying.
    ClickedHearPassage: () => {
      if (Option.isSome(model.listen.playing)) return { model: modifyFields(model, { listen: (listen) => ({ ...listen, playing: Option.none() }) }) };
      const passage = readyPassage(model.deck);
      if (Option.isNone(passage) || model.mic._tag !== "Idle") return { model };
      const play = model.listen.plays + 1;
      return { model: modifyFields(model, { listen: () => ({ plays: play, error: "", playing: Option.some({ play, sound: Sound.Voice({ text: passage.value.text }), ready: false }) }) }) };
    },

    // Under a scored reading: the reader's own take, or the passage in the reader's voice.
    ClickedListen: ({ kind }) => {
      if (model.screen._tag !== "Results") return { model };
      const playing = Option.filter(model.listen.playing, (p) => (p.sound._tag === "Mine") === (kind === "mine"));
      if (Option.isSome(playing)) return { model: modifyFields(model, { listen: (listen) => ({ ...listen, playing: Option.none() }) }) };
      const { result } = model.screen;
      const play = model.listen.plays + 1;
      const sound: Sound = kind === "mine" ? Sound.Mine({ clip: result.recording }) : Sound.Voice({ text: result.passage.text });
      // The take plays at once; the voice has to be made first.
      return { model: modifyFields(model, { listen: () => ({ plays: play, error: "", playing: Option.some({ play, sound, ready: kind === "mine" }) }) }) };
    },

    // A take
    ClickedRecord: () => {
      if (model.screen._tag !== "Reading" || model.mic._tag !== "Idle" || Option.isNone(readyPassage(model.deck))) return { model };
      const take = model.takes + 1;
      return {
        model: modifyFields(silent(model), { takes: () => take, mic: () => Mic.Starting({ take, use: "reading" }), micError: () => "", reading: () => freshReading }),
        commands: [StopPlayback()],
      };
    },

    ClickedStopRecording: () => {
      const { mic } = model;
      if (mic._tag !== "Recording" || mic.use !== "reading") return { model };
      return { model: modifyFields(model, { mic: () => finishing(mic) }), commands: [FinishRecording({ take: mic.take })] };
    },

    ClickedCancelJudging: () =>
      model.screen._tag === "Judging"
        ? { model: modifyFields(model, { screen: () => Screen.Reading() }), commands: [JudgeReading.Interrupt(() => Message.CompletedCancelJudgeReading())] }
        : { model },

    // Words
    ClickedMarkedWord: ({ index }) => {
      if (model.screen._tag !== "Results") return { model };
      if (model.overlay._tag === "Word" && model.overlay.anchor === `mark-${index}`) return { model: closeOverlay(model) };
      const words = model.screen.result.judgement.words;
      const word = words[index];
      if (!word || !isMarked(word.verdict)) return { model };
      const [practising, lookUp] = practise(closeOverlay(model), markedWord(words, word));
      return { model: modifyFields(practising, { overlay: () => Overlay.Word({ anchor: `mark-${index}` }) }), commands: lookUp };
    },

    ClickedBankWord: ({ key }) => {
      if (model.overlay._tag === "Word" && model.overlay.anchor === `bank-${key}`) return { model: closeOverlay(model) };
      const word = model.progress.words[key];
      if (!word) return { model };
      const [practising, lookUp] = practise(closeOverlay(model), bankWord(word));
      return { model: modifyFields(practising, { overlay: () => Overlay.Word({ anchor: `bank-${key}` }) }), commands: lookUp };
    },

    ClickedShowAllWords: () => ({ model: modifyFields(model, { bankOpen: (open) => !open }) }),

    ClickedPractiseMissed: () => {
      if (model.screen._tag !== "Results") return { model };
      const { result } = model.screen;
      return drill(model, result.score.missed.map((w) => markedWord(result.judgement.words, w)), 0, Option.some(result));
    },

    ClickedPractiseBank: () => drill(model, toGo(model.progress.words).map(bankWord), 0, Option.none()),

    ClickedHearWord: () =>
      Option.match(model.practising, {
        onNone: () => ({ model }),
        onSome: ({ id, word, speaking }) =>
          speaking ? { model } : { model: setPractising(model, (p) => ({ ...p, speaking: true })), commands: [SpeakWord({ id, word: word.word })] },
      }),

    // Start a take of just the word, or stop the one being recorded.
    ClickedTryWord: () => {
      const { mic } = model;
      if (Option.isNone(model.practising)) return { model };
      if (mic._tag === "Recording" && mic.use === "word") return { model: modifyFields(model, { mic: () => finishing(mic) }), commands: [FinishRecording({ take: mic.take })] };
      if (mic._tag !== "Idle" || model.practising.value.attempt._tag === "Checking") return { model };
      const take = model.takes + 1;
      return { model: modifyFields(silent(model), { takes: () => take, mic: () => Mic.Starting({ take, use: "word" }), micError: () => "" }), commands: [StopPlayback()] };
    },

    ClickedDrillNext: () => {
      if (model.screen._tag !== "Drill") return { model };
      const { words, index, back } = model.screen;
      return index >= words.length - 1 ? show(model, afterDrill(back)) : drill(model, words, index + 1, back);
    },

    ClickedDrillPrevious: () =>
      model.screen._tag === "Drill" && model.screen.index > 0 ? drill(model, model.screen.words, model.screen.index - 1, model.screen.back) : { model },

    ClickedStopDrill: () => (model.screen._tag === "Drill" ? show(model, afterDrill(model.screen.back)) : { model }),

    // Readers
    ClickedChangeReader: () => ({
      model: modifyFields(closeOverlay(model), { overlay: () => Overlay.Readers({ adding: "", renaming: Option.none(), confirming: Option.none(), newId: Option.none() }) }),
      commands: [MintReaderId()],
    }),

    PickedReader: ({ id }) => {
      const progress = switchTo(model.progress, id);
      const closed = modifyFields(model, { overlay: () => Overlay.Closed() });
      return progress === model.progress ? { model: closed } : { model: modifyFields(closed, { progress: () => progress }), commands: save(progress) };
    },

    ClickedRename: () =>
      model.overlay._tag === "Readers"
        ? { model: modifyFields(model, { overlay: () => Overlay.Readers({ ...readers(model.overlay), renaming: Option.some(model.progress.readerName) }) }), commands: [FocusField({ id: "practice-reader-rename" })] }
        : { model },

    ChangedRename: ({ name }) =>
      model.overlay._tag === "Readers" && Option.isSome(model.overlay.renaming)
        ? { model: modifyFields(model, { overlay: () => Overlay.Readers({ ...readers(model.overlay), renaming: Option.some(name) }) }) }
        : { model },

    SubmittedRename: () => {
      if (model.overlay._tag !== "Readers" || Option.isNone(model.overlay.renaming) || !model.overlay.renaming.value.trim()) return { model };
      const progress = renameReader(model.progress, model.overlay.renaming.value);
      return { model: modifyFields(model, { progress: () => progress, overlay: () => Overlay.Readers({ ...readers(model.overlay), renaming: Option.none() }) }), commands: save(progress) };
    },

    // Removing asks twice.
    ClickedRemoveReader: ({ id }) => {
      if (model.overlay._tag !== "Readers") return { model };
      if (!Option.contains(model.overlay.confirming, id)) return { model: modifyFields(model, { overlay: () => Overlay.Readers({ ...readers(model.overlay), confirming: Option.some(id) }) }) };
      const progress = removeReader(model.progress, id);
      return { model: modifyFields(model, { progress: () => progress, overlay: () => Overlay.Readers({ ...readers(model.overlay), confirming: Option.none() }) }), commands: save(progress) };
    },

    ChangedNewReader: ({ name }) =>
      model.overlay._tag === "Readers" ? { model: modifyFields(model, { overlay: () => Overlay.Readers({ ...readers(model.overlay), adding: name }) }) } : { model },

    // A new reader starts from nothing at the current level, and becomes current.
    SubmittedNewReader: () => {
      if (model.overlay._tag !== "Readers" || !model.overlay.adding.trim() || Option.isNone(model.overlay.newId)) return { model };
      const progress = addReader(model.progress, model.overlay.adding, model.overlay.newId.value);
      return { model: modifyFields(model, { progress: () => progress, overlay: () => Overlay.Closed() }), commands: save(progress) };
    },

    // From Commands
    MintedReaderId: ({ id }) =>
      model.overlay._tag === "Readers" ? { model: modifyFields(model, { overlay: () => Overlay.Readers({ ...readers(model.overlay), newId: Option.some(id) }) }) } : { model },

    LoadedPassage: ({ load, passage }) => {
      const waited = Option.contains(model.deck.awaited, load);
      const [dealt, ahead] = withDeck(waited ? silent(model) : model, loaded(model.deck, load, passage, LoadPassage));
      return ahead.length ? { model: dealt, commands: ahead } : { model: dealt };
    },

    FailedLoadPassage: ({ load }) => ({ model: modifyFields(model, { deck: (deck) => failed(deck, load) }) }),

    RecordedTake: ({ take, recording }) => {
      if (model.mic._tag !== "Finishing" || model.mic.take !== take) return { model };
      const { use, seconds } = model.mic;
      const idle = modifyFields(model, { mic: () => Mic.Idle() });
      if (use === "word") {
        return Option.match(model.practising, {
          onNone: () => ({ model: idle }),
          onSome: ({ id, word }) => ({ model: setPractising(idle, (p) => ({ ...p, attempt: Attempt.Checking() })), commands: [JudgeWord({ id, word: word.word, recording })] }),
        });
      }
      return Option.match(readyPassage(model.deck), {
        onNone: () => ({ model: idle }),
        onSome: (passage) => ({
          model: modifyFields(idle, { screen: () => Screen.Judging({ take, seconds }), reading: (reading) => ({ ...reading, error: "", notice: "" }) }),
          commands: [JudgeReading({ take, passage, recording })],
        }),
      });
    },

    FailedFinishRecording: ({ take }) => (model.mic._tag === "Finishing" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Idle() }) } : { model }),

    SucceededJudgeReading: ({ take, passage, judgement, score, speech, phrase, recording, at }) => {
      if (model.screen._tag !== "Judging" || model.screen.take !== take) return { model };
      const progress = {
        ...model.progress,
        ...applyRound(model.progress, {
          passageId: passage.id, accuracy: score.accuracy, wcpm: score.wcpm, phrasing: judgement.prosody?.phrasing ?? 0, points: score.points,
          missed: score.missed.map((w) => w.word), clean: judgement.words.filter((w) => w.verdict === "correct").map((w) => w.word),
        }, at),
      };
      const result: Result = { passage, judgement, score, speech, phrase, recording, streakDay: progress.streak.days };
      // The judge is done, so leaving its screen tells nobody to stop.
      return show(modifyFields(model, { progress: () => progress, screen: () => Screen.Reading() }), Screen.Results({ result }), save(progress));
    },

    RejectedOffScript: ({ take }) =>
      model.screen._tag === "Judging" && model.screen.take === take
        ? { model: modifyFields(model, { screen: () => Screen.Reading(), reading: (reading) => ({ ...reading, notice: OFF_SCRIPT }) }) }
        : { model },

    FailedJudgeReading: ({ take, error }) =>
      model.screen._tag === "Judging" && model.screen.take === take
        ? { model: modifyFields(model, { screen: () => Screen.Reading(), reading: (reading) => ({ ...reading, error }) }) }
        : { model },

    CompletedCancelJudgeReading: () => ({ model }),

    // Only a clean read counts: a lone word is too easily misheard to hold a miss against the reader.
    SucceededJudgeWord: ({ id, result, heard, at }) =>
      Option.match(practisingId(model, id), {
        onNone: () => ({ model }),
        onSome: ({ word, attempt }) => {
          if (attempt._tag !== "Checking") return { model };
          const attempted = setPractising(model, (p) => ({
            ...p,
            attempt: result === "unsure" ? Attempt.Failed({ message: "Nothing was heard clearly. Try once more." }) : Attempt.Done({ ok: result === "correct", heard }),
          }));
          if (result !== "correct") return { model: attempted };
          const progress = { ...model.progress, ...applyWordAttempt(model.progress, word.word, true, at) };
          return { model: modifyFields(attempted, { progress: () => progress }), commands: save(progress) };
        },
      }),

    FailedJudgeWord: ({ id, error }) =>
      Option.isSome(practisingId(model, id)) ? { model: setPractising(model, (p) => ({ ...p, attempt: Attempt.Failed({ message: error }) })) } : { model },

    SucceededLookUpWord: ({ id, info }) =>
      Option.isSome(practisingId(model, id)) ? { model: setPractising(model, (p) => ({ ...p, lookup: Lookup.Done({ info }) })) } : { model },

    FailedLookUpWord: ({ id, error }) =>
      Option.isSome(practisingId(model, id)) ? { model: setPractising(model, (p) => ({ ...p, lookup: Lookup.Failed({ message: error }) })) } : { model },

    CompletedSpeakWord: ({ id }) => (Option.isSome(practisingId(model, id)) ? { model: setPractising(model, (p) => ({ ...p, speaking: false })) } : { model }),

    FailedSpeakWord: ({ id, error }) =>
      Option.isSome(practisingId(model, id)) ? { model: setPractising(model, (p) => ({ ...p, speaking: false, attempt: Attempt.Failed({ message: error }) })) } : { model },

    CompletedSaveProgress: () => ({ model }),
    FailedSaveProgress: () => ({ model }),
    CompletedStopPlayback: () => ({ model }),
    CompletedFocus: () => ({ model }),
    CompletedNavigate: () => ({ model }),
    CompletedPlace: () => ({ model }),
    CompletedHoldDialog: () => ({ model }),

    // From the microphone
    AcquiredMic: ({ take }) => {
      const { mic } = model;
      return mic._tag === "Starting" && mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Recording({ take, use: mic.use, seconds: 0 }) }) } : { model };
    },

    FailedAcquireMic: ({ error }) => (model.mic._tag === "Starting" ? { model: modifyFields(model, { mic: () => Mic.Idle(), micError: () => error }) } : { model }),

    ReleasedMic: () => ({ model }),

    // From Subscriptions
    DismissedOverlay: () => ({ model: closeOverlay(model) }),

    ChangedDay: ({ today }) => ({ model: modifyFields(model, { today: () => today }) }),

    TickedRecording: ({ take }) => {
      const { mic } = model;
      return mic._tag === "Recording" && mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Recording({ take, use: mic.use, seconds: mic.seconds + 1 }) }) } : { model };
    },

    MeasuredMicLevel: ({ take, level }) =>
      model.mic._tag === "Recording" && model.mic.use === "reading" && model.mic.take === take
        ? { model: modifyFields(model, { reading: (reading) => ({ ...reading, levels: [...reading.levels.slice(1), level] }) }) }
        : { model },

    FailedRecording: ({ take }) =>
      model.mic._tag !== "Idle" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Idle(), micError: () => "Recording failed. Please try again." }) } : { model },

    // The coach marks the passage as the reader goes; the full check after the take decides the score.
    HeardLive: ({ take, segments }) => {
      const passage = readyPassage(model.deck);
      if (model.mic._tag !== "Recording" || model.mic.use !== "reading" || model.mic.take !== take || Option.isNone(passage)) return { model };
      const live = advanceLive(model.reading.live as LiveState, tokens(passage.value.text), segments);
      return { model: modifyFields(model, { reading: (reading) => ({ ...reading, live }) }) };
    },

    StartedPlayback: ({ play }) => ({
      model: modifyFields(model, { listen: (listen) => ({ ...listen, playing: Option.map(listen.playing, (p) => (p.play === play ? { ...p, ready: true } : p)) }) }),
    }),

    EndedPlayback: ({ play }) => ({
      model: modifyFields(model, { listen: (listen) => ({ ...listen, playing: Option.filter(listen.playing, (p) => p.play !== play) }) }),
    }),

    FailedPlayback: ({ play, error }) =>
      Option.exists(model.listen.playing, (p) => p.play === play)
        ? { model: modifyFields(model, { listen: (listen) => ({ ...listen, playing: Option.none(), error }) }) }
        : { model },
  });

// INIT ----------------------------------------------------------------------------------------

export const emptyModel = (flags: Flags): Model => ({
  progress: fromStored(flags.stored),
  today: flags.today,
  screen: Screen.Start(),
  overlay: Overlay.Closed(),
  bankOpen: false,
  deck: emptyDeck,
  listen: { playing: Option.none(), plays: 0, error: "" },
  mic: Mic.Idle(),
  micError: "",
  takes: 0,
  reading: freshReading,
  practising: Option.none(),
  practised: 0,
});

/** Practice opens on its start; nothing is fetched until the reader starts reading. */
export const init = (flags: Flags): Return => ({ model: emptyModel(flags) });
