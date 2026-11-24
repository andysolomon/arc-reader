/**
 * UPDATE and INIT. Pure: the only place state changes. No clock, no randomness, no requests;
 * each of those is a Command whose answer comes back as a Message.
 *
 * Answers carry a number (a load, a take, a word's id), and one whose number is no longer the
 * Model's is dropped. That is how closing a screen or cancelling the judge "stops" work that is
 * already on its way back.
 */
import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import type { Band } from "@readaloud/practice/bands";
import { deal as dealDeck, emptyDeck, failed, loaded, onTable, readyPassage } from "@readaloud/practice/deck";
import { LIVE_START, advanceLive, type LiveState } from "@readaloud/practice/live";
import { isMarked } from "@readaloud/practice/marks";
import { addReader, applyRound, applyWordAttempt, fromStored, removeReader, renameReader, switchTo, toGo } from "@readaloud/practice/progress";
import { tokens } from "@readaloud/practice/words";
import { FinishRecording, FocusField, JudgeReading, JudgeWord, LoadPassage, LookUpWord, MintReaderId, SaveProgress, ScrollToPlace, ScrollToTop, SpeakWord, StopPlayback } from "./commands";
import type { MicService } from "@readaloud/practice/mic";
import { Attempt, Lookup, Message, Mic, Screen, Sheet, Sound, type Deck, type Flags, type MicUse, type Model, type Passage, type PracticeWord, type Practising, type Progress, type Result } from "./model";
import { authorOf, bankWord, practiceWord } from "./text";

type Return = Update.Return<Model, Message, MicService>;
type Commands = Update.Commands<Message, MicService>;

/** Bars in the wave under a take being recorded. */
export const WAVE_BARS = 42;
const OFF_SCRIPT = "That recording didn't match the passage, so it wasn't scored. Read the passage aloud, then stop.";

// The deck ------------------------------------------------------------------------------------

export { readyPassage };

/** A new passage at `band`, by the shared deck rules (packages/practice/src/deck.ts). */
export const deal = (deck: Deck, band: Band): [Deck, Commands] => dealDeck(deck, band, LoadPassage);

// Pieces of the Model -------------------------------------------------------------------------

const freshReading: Model["reading"] = { judging: Option.none(), error: "", notice: "", live: LIVE_START, levels: Array<number>(WAVE_BARS).fill(0) };

const silent = (model: Model): Model => modifyFields(model, { listen: (listen) => ({ ...listen, playing: Option.none(), error: "" }) });

const save = (progress: Progress): Commands => [SaveProgress({ progress })];

/** The take the microphone is on, when it is recording for `use`. */
const takeFor = (mic: Mic, use: MicUse): Option.Option<number> => (mic._tag !== "Idle" && mic.use === use ? Option.some(mic.take) : Option.none());

/** Stop was pressed: the take is being closed into a recording. */
const finishing = ({ take, use, seconds }: Extract<Mic, { _tag: "Recording" }>): Mic => Mic.Finishing({ take, use, seconds });

/** Show a word for practice: nothing tried yet, and its meaning looked up. */
const practise = (model: Model, word: PracticeWord): [Model, Commands] => {
  const id = model.practised + 1;
  return [
    modifyFields(model, {
      practised: () => id,
      practising: () => Option.some({ id, word, attempt: Attempt.Idle(), speaking: false, lookup: Lookup.Loading() }),
      mic: () => Mic.Idle(),
      micError: () => "",
    }),
    [LookUpWord({ id, word: word.word, sentence: word.sentence })],
  ];
};

const notPractising = (model: Model): Model =>
  modifyFields(model, { practising: () => Option.none(), mic: (mic) => (mic._tag !== "Idle" && mic.use === "word" ? Mic.Idle() : mic) });

/**
 * Another screen: it starts at its top with no sheet, nothing playing and the microphone off.
 * A judge still listening to a take is told to stop.
 */
const show = (model: Model, screen: Screen, more: Commands = []): Return => {
  const judging = Option.isSome(model.reading.judging);
  return {
    model: modifyFields(silent(model), {
      screen: () => screen,
      sheet: () => Sheet.Closed(),
      practising: () => Option.none(),
      mic: () => Mic.Idle(),
      micError: () => "",
      reading: () => freshReading,
    }),
    commands: [ScrollToTop(), StopPlayback(), ...(judging ? [JudgeReading.Interrupt(() => Message.CompletedCancelJudgeReading())] : []), ...more],
  };
};

/** The sheet closes; a word being practised in it is put away, and a take of it dropped. */
const closeSheet = (model: Model): Return => ({ model: modifyFields(model.sheet._tag === "Word" ? notPractising(model) : model, { sheet: () => Sheet.Closed() }) });

/** The drill's word at `index`, on the screen it came from when there is none. */
const drill = (model: Model, words: ReadonlyArray<PracticeWord>, index: number, back: Option.Option<Result>): Return => {
  const word = words[index];
  if (!word) return { model };
  const entering = model.screen._tag !== "Drill";
  const shown = entering ? show(model, Screen.Drill({ words, index, back })) : { model: modifyFields(model, { screen: () => Screen.Drill({ words, index, back }) }), commands: [StopPlayback()] };
  const [practising, lookUp] = practise(shown.model, word);
  return { model: practising, commands: [...(shown.commands ?? []), ...lookUp] };
};

const withDeck = (model: Model, [deck, commands]: [Deck, Commands]): [Model, Commands] => [modifyFields(model, { deck: () => deck }), commands];

/** The reader or their level changed: keep it, and bring a passage for them. */
const changeProgress = (model: Model, progress: Progress, band: Option.Option<Band>): [Model, Commands] => {
  const changed = modifyFields(model, { progress: () => progress });
  if (Option.isNone(band)) return [changed, save(progress)];
  const [dealt, load] = withDeck(changed, deal(changed.deck, band.value));
  return [dealt, [...save(progress), ...load]];
};

const practisingId = (model: Model, id: number) => Option.filter(model.practising, (p) => p.id === id);
const setPractising = (model: Model, f: (practising: Practising) => Practising): Model =>
  modifyFields(model, { practising: (practising) => Option.map(practising, f) });

// UPDATE --------------------------------------------------------------------------------------

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    // Getting around
    ClickedTab: ({ tab }) => ({
      model: modifyFields(notPractising(silent(model)), { tab: () => tab, sheet: () => Sheet.Closed(), wordsTab: (was) => (tab === model.tab ? was : "todo") }),
      commands: tab === model.tab ? [] : [ScrollToTop()],
    }),

    ClickedStartReading: () => (Option.isSome(readyPassage(model.deck)) ? show(model, Screen.Reading()) : { model }),

    ClickedCloseReading: () => show(model, Screen.Tabs()),

    // The passage just read gives way to a new one, wherever the reader goes next.
    ClickedCloseResults: () => {
      const [dealt, load] = withDeck(model, deal(model.deck, model.progress.band));
      return show(dealt, Screen.Tabs(), load);
    },

    ClickedNextPassage: () => {
      const [dealt, load] = withDeck(model, deal(model.deck, model.progress.band));
      return show(dealt, Screen.Reading(), load);
    },

    ClickedReadAgain: ({ passage }) => show(modifyFields(model, { deck: (deck) => onTable(deck, passage) }), Screen.Reading()),

    ClickedCloseSheet: () => closeSheet(model),

    // The passage
    ClickedAnotherPassage: () => {
      if (model.deck.status === "Loading" || model.mic._tag !== "Idle" || Option.isSome(model.reading.judging)) return { model };
      const [dealt, load] = withDeck(silent(model), deal(model.deck, model.progress.band));
      return { model: modifyFields(dealt, { reading: (reading) => ({ ...reading, error: "", notice: "" }) }), commands: load };
    },

    PickedBand: ({ band }) => {
      const fromSheet = model.sheet._tag === "Level";
      const closed = modifyFields(model, { sheet: () => Sheet.Closed() });
      // The level sheet leaves the passage alone when the level it is at is picked again.
      if (fromSheet && band === model.progress.band) return { model: closed };
      const [changed, commands] = changeProgress(silent(closed), { ...model.progress, band }, Option.some(band));
      return { model: modifyFields(changed, { reading: (reading) => ({ ...reading, error: "", notice: "" }) }), commands };
    },

    ClickedLevel: () => (model.mic._tag === "Idle" && Option.isNone(model.reading.judging) ? { model: modifyFields(model, { sheet: () => Sheet.Level() }) } : { model }),

    ClickedListen: ({ kind }) => {
      const playing = Option.filter(model.listen.playing, (p) => (p.sound._tag === "Mine") === (kind === "mine"));
      // Pressing what's playing stops it.
      if (Option.isSome(playing)) return { model: modifyFields(model, { listen: (listen) => ({ ...listen, playing: Option.none() }) }) };
      const result = model.screen._tag === "Results" ? Option.some(model.screen.result) : Option.none();
      const sound: Option.Option<Sound> = kind === "mine"
        ? Option.map(result, ({ recording }) => Sound.Mine({ clip: recording }))
        : Option.map(Option.orElse(Option.map(result, (r) => r.passage), () => readyPassage(model.deck)), ({ text }) => Sound.Voice({ text }));
      if (Option.isNone(sound)) return { model };
      const play = model.listen.plays + 1;
      // The reader's own take plays at once; the voice has to be made first.
      return { model: modifyFields(model, { listen: () => ({ plays: play, error: "", playing: Option.some({ play, sound: sound.value, ready: kind === "mine" }) }) }) };
    },

    // A take
    ClickedRecord: () => {
      if (model.mic._tag !== "Idle" || Option.isSome(model.reading.judging) || Option.isNone(readyPassage(model.deck))) return { model };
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
      Option.isSome(model.reading.judging)
        ? {
          model: modifyFields(model, { reading: (reading) => ({ ...reading, judging: Option.none() }) }),
          commands: [JudgeReading.Interrupt(() => Message.CompletedCancelJudgeReading())],
        }
        : { model },

    // Words
    ClickedMarkedWord: ({ index }) => {
      if (model.screen._tag !== "Results") return { model };
      const words = model.screen.result.judgement.words;
      const word = words[index];
      if (!word || !isMarked(word.verdict)) return { model };
      const [practising, lookUp] = practise(silent(model), practiceWord(words, word));
      return { model: modifyFields(practising, { sheet: () => Sheet.Word({ from: String(index) }) }), commands: lookUp };
    },

    ClickedPractiseMissed: () => {
      if (model.screen._tag !== "Results") return { model };
      const { result } = model.screen;
      return drill(model, result.score.missed.map((w) => practiceWord(result.judgement.words, w)), 0, Option.some(result));
    },

    PickedWordsTab: ({ tab }) => ({ model: modifyFields(model, { wordsTab: () => tab }) }),

    ClickedBankWord: ({ key }) => {
      const word = model.progress.words[key];
      if (!word) return { model };
      const [practising, lookUp] = practise(model, bankWord(word));
      return { model: modifyFields(practising, { sheet: () => Sheet.Word({ from: key }) }), commands: lookUp };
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
      return { model: modifyFields(model, { takes: () => take, mic: () => Mic.Starting({ take, use: "word" }), micError: () => "" }), commands: [StopPlayback()] };
    },

    ClickedDrillNext: () => {
      if (model.screen._tag !== "Drill") return { model };
      const { words, index, back } = model.screen;
      return index >= words.length - 1 ? show(model, Option.match(back, { onNone: () => Screen.Tabs(), onSome: (result) => Screen.Results({ result }) })) : drill(model, words, index + 1, back);
    },

    ClickedDrillPrevious: () => {
      if (model.screen._tag !== "Drill" || model.screen.index === 0) return { model };
      return drill(model, model.screen.words, model.screen.index - 1, model.screen.back);
    },

    ClickedStopDrill: () =>
      model.screen._tag === "Drill"
        ? show(model, Option.match(model.screen.back, { onNone: () => Screen.Tabs(), onSome: (result) => Screen.Results({ result }) }))
        : { model },

    // Readers
    ClickedReaders: () => ({
      model: modifyFields(model, { sheet: () => Sheet.Readers({ adding: "", renaming: Option.none(), confirming: Option.none(), newId: Option.none() }) }),
      commands: [MintReaderId()],
    }),

    // Switching brings the other reader's level, and a passage at it.
    PickedReader: ({ id }) => {
      const progress = switchTo(model.progress, id);
      const closed = modifyFields(model, { sheet: () => Sheet.Closed() });
      if (progress.readerId === model.progress.readerId) return { model: closed };
      const [changed, commands] = changeProgress(silent(closed), progress, Option.some(progress.band));
      return { model: changed, commands };
    },

    ClickedRename: () => {
      if (model.sheet._tag !== "Readers") return { model };
      const opening = Option.isNone(model.sheet.renaming);
      return {
        model: modifyFields(model, { sheet: () => Sheet.Readers({ ...readers(model.sheet), renaming: opening ? Option.some(model.progress.readerName) : Option.none() }) }),
        commands: opening ? [FocusField({ id: "reader-rename" })] : [],
      };
    },

    ChangedRename: ({ name }) =>
      model.sheet._tag === "Readers" && Option.isSome(model.sheet.renaming)
        ? { model: modifyFields(model, { sheet: () => Sheet.Readers({ ...readers(model.sheet), renaming: Option.some(name) }) }) }
        : { model },

    SubmittedRename: () => {
      if (model.sheet._tag !== "Readers" || Option.isNone(model.sheet.renaming) || !model.sheet.renaming.value.trim()) return { model };
      const progress = renameReader(model.progress, model.sheet.renaming.value);
      return { model: modifyFields(model, { progress: () => progress, sheet: () => Sheet.Readers({ ...readers(model.sheet), renaming: Option.none() }) }), commands: save(progress) };
    },

    // Removing asks twice.
    ClickedRemoveReader: ({ id }) => {
      if (model.sheet._tag !== "Readers") return { model };
      if (!Option.contains(model.sheet.confirming, id)) return { model: modifyFields(model, { sheet: () => Sheet.Readers({ ...readers(model.sheet), confirming: Option.some(id) }) }) };
      const progress = removeReader(model.progress, id);
      return { model: modifyFields(model, { progress: () => progress, sheet: () => Sheet.Readers({ ...readers(model.sheet), confirming: Option.none() }) }), commands: save(progress) };
    },

    ChangedNewReader: ({ name }) =>
      model.sheet._tag === "Readers" ? { model: modifyFields(model, { sheet: () => Sheet.Readers({ ...readers(model.sheet), adding: name }) }) } : { model },

    // A new reader starts from nothing at the current level, and becomes current.
    SubmittedNewReader: () => {
      if (model.sheet._tag !== "Readers" || !model.sheet.adding.trim() || Option.isNone(model.sheet.newId)) return { model };
      const progress = addReader(model.progress, model.sheet.adding, model.sheet.newId.value);
      const [changed, commands] = changeProgress(silent(modifyFields(model, { sheet: () => Sheet.Closed() })), progress, Option.some(progress.band));
      return { model: changed, commands };
    },

    // From Commands
    MintedReaderId: ({ id }) =>
      model.sheet._tag === "Readers" ? { model: modifyFields(model, { sheet: () => Sheet.Readers({ ...readers(model.sheet), newId: Option.some(id) }) }) } : { model },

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
          model: modifyFields(idle, { reading: (reading) => ({ ...reading, error: "", notice: "", judging: Option.some({ take, seconds }) }) }),
          commands: [JudgeReading({ take, passage, recording })],
        }),
      });
    },

    FailedFinishRecording: ({ take }) => (model.mic._tag === "Finishing" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Idle() }) } : { model }),

    SucceededJudgeReading: ({ take, result, at }) => {
      if (!Option.exists(model.reading.judging, (judging) => judging.take === take)) return { model };
      const { passage, judgement, score } = result;
      const progress = {
        ...model.progress,
        ...applyRound(model.progress, {
          passageId: passage.id, title: passage.title, author: authorOf(passage) || undefined,
          accuracy: score.accuracy, wcpm: score.wcpm, phrasing: judgement.prosody?.phrasing ?? 0, points: score.points,
          missed: score.missed.map((w) => w.word), clean: judgement.words.filter((w) => w.verdict === "correct").map((w) => w.word),
        }, at),
      };
      const judged = modifyFields(model, { progress: () => progress, reading: (reading) => ({ ...reading, judging: Option.none() }) });
      return show(judged, Screen.Results({ result }), save(progress));
    },

    RejectedOffScript: ({ take }) =>
      Option.exists(model.reading.judging, (judging) => judging.take === take)
        ? { model: modifyFields(model, { reading: (reading) => ({ ...reading, judging: Option.none(), notice: OFF_SCRIPT }) }) }
        : { model },

    FailedJudgeReading: ({ take, error }) =>
      Option.exists(model.reading.judging, (judging) => judging.take === take)
        ? { model: modifyFields(model, { reading: (reading) => ({ ...reading, judging: Option.none(), error }) }) }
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
    CompletedScroll: () => ({ model }),
    CompletedFocus: () => ({ model }),
    CompletedHoldSheet: () => ({ model }),

    // From the microphone
    AcquiredMic: ({ take }) => {
      const { mic } = model;
      return mic._tag === "Starting" && mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Recording({ take, use: mic.use, seconds: 0 }) }) } : { model };
    },

    FailedAcquireMic: ({ error }) => (model.mic._tag === "Starting" ? { model: modifyFields(model, { mic: () => Mic.Idle(), micError: () => error }) } : { model }),

    ReleasedMic: () => ({ model }),

    // From Subscriptions
    DismissedSheet: () => closeSheet(model),

    ChangedDay: ({ today }) => ({ model: modifyFields(model, { today: () => today }) }),

    TickedRecording: ({ take }) => {
      const { mic } = model;
      return mic._tag === "Recording" && mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Recording({ take, use: mic.use, seconds: mic.seconds + 1 }) }) } : { model };
    },

    MeasuredMicLevel: ({ take, level }) =>
      Option.contains(takeFor(model.mic, "reading"), take)
        ? { model: modifyFields(model, { reading: (reading) => ({ ...reading, levels: [...reading.levels.slice(1), level] }) }) }
        : { model },

    FailedRecording: ({ take }) =>
      model.mic._tag !== "Idle" && model.mic.take === take ? { model: modifyFields(model, { mic: () => Mic.Idle(), micError: () => "Recording failed. Please try again." }) } : { model },

    // The coach marks the passage as the reader goes; the full check after the take decides the score.
    HeardLive: ({ take, segments }) => {
      const passage = readyPassage(model.deck);
      if (!Option.contains(takeFor(model.mic, "reading"), take) || Option.isNone(passage)) return { model };
      const live = advanceLive(model.reading.live as LiveState, tokens(passage.value.text), segments);
      return {
        model: modifyFields(model, { reading: (reading) => ({ ...reading, live }) }),
        commands: live.cursor !== model.reading.live.cursor && live.cursor > 0 ? [ScrollToPlace()] : [],
      };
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

/** The Readers sheet's fields, to change one of them. */
const readers = (sheet: Sheet) => {
  if (sheet._tag !== "Readers") throw new Error("The Readers sheet is not open.");
  const { adding, renaming, confirming, newId } = sheet;
  return { adding, renaming, confirming, newId };
};

// INIT ----------------------------------------------------------------------------------------

export const emptyModel = (flags: Flags): Model => ({
  progress: fromStored(flags.stored),
  today: flags.today,
  coarsePointer: flags.coarsePointer,
  tab: "read",
  screen: Screen.Tabs(),
  sheet: Sheet.Closed(),
  wordsTab: "todo",
  deck: emptyDeck,
  listen: { playing: Option.none(), plays: 0, error: "" },
  mic: Mic.Idle(),
  micError: "",
  takes: 0,
  reading: freshReading,
  practising: Option.none(),
  practised: 0,
});

/** A passage for whoever is reading, at their level. */
export const init = (flags: Flags): Return => {
  const model = emptyModel(flags);
  const [dealt, commands] = withDeck(model, deal(model.deck, model.progress.band));
  return { model: dealt, commands };
};
