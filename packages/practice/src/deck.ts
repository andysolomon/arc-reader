/**
 * The passage on the table and the one after it, as pure functions over a Deck (schemas.ts).
 * The next passage is fetched while this one is read, since finding a news passage that fits
 * can take a while. `load` builds the app's own Command for one fetch; answers carry its
 * number, and one nobody waits for any more is dropped.
 */
import { Option } from "effect";
import type { Band } from "./bands";
import type { Deck, Passage } from "./schemas";

export type LoadArgs = { readonly band: Band; readonly avoid: ReadonlyArray<string>; readonly load: number };

/** Passages remembered as read lately. */
const RECENT = 12;

export const emptyDeck: Deck = { passage: Option.none(), status: "Idle", recent: [], loads: 0, awaited: Option.none(), upcoming: Option.none() };

/** A passage on the table, remembered as read. */
export const onTable = (deck: Deck, passage: Passage): Deck => ({
  ...deck,
  passage: Option.some(passage),
  status: "Ready",
  awaited: Option.none(),
  recent: [...deck.recent.filter((id) => id !== passage.id), passage.id].slice(-RECENT),
});

export const fetchAhead = <C>(deck: Deck, band: Band, load: (args: LoadArgs) => C): [Deck, C[]] => {
  const next = deck.loads + 1;
  return [{ ...deck, loads: next, upcoming: Option.some({ band, load: next, passage: Option.none() }) }, [load({ band, avoid: deck.recent, load: next })]];
};

/** A new passage at `band`: the one fetched ahead when it is for this level, else a fresh load. */
export const deal = <C>(deck: Deck, band: Band, load: (args: LoadArgs) => C): [Deck, C[]] => {
  const ahead = Option.filter(deck.upcoming, (upcoming) => upcoming.band === band);
  if (Option.isSome(ahead)) {
    const { load: number, passage } = ahead.value;
    // Already here: put it up and fetch the one after. Still coming: wait for that same load.
    return Option.isSome(passage)
      ? fetchAhead(onTable({ ...deck, upcoming: Option.none() }, passage.value), band, load)
      : [{ ...deck, status: "Loading", awaited: Option.some(number), upcoming: Option.none() }, []];
  }
  const next = deck.loads + 1;
  return [{ ...deck, status: "Loading", loads: next, awaited: Option.some(next), upcoming: Option.none() }, [load({ band, avoid: deck.recent, load: next })]];
};

/** A passage arrived: on the table when it was waited for (and the next is fetched), else kept as the one ahead. */
export const loaded = <C>(deck: Deck, number: number, passage: Passage, load: (args: LoadArgs) => C): [Deck, C[]] =>
  Option.contains(deck.awaited, number)
    ? fetchAhead(onTable(deck, passage), passage.band, load)
    : [{ ...deck, upcoming: Option.map(deck.upcoming, (upcoming) => (upcoming.load === number ? { ...upcoming, passage: Option.some(passage) } : upcoming)) }, []];

/** A fetch failed: the deck says so when it was waited for, and forgets it when it was only ahead. */
export const failed = (deck: Deck, number: number): Deck =>
  Option.contains(deck.awaited, number)
    ? { ...deck, status: "Failed", awaited: Option.none() }
    : { ...deck, upcoming: Option.filter(deck.upcoming, (upcoming) => upcoming.load !== number) };

/** Stop waiting: the passage on the table stays, and a load still out is dropped when it answers. */
export const stopWaiting = (deck: Deck): Deck =>
  deck.status === "Loading" ? { ...deck, status: Option.isSome(deck.passage) ? "Ready" : "Idle", awaited: Option.none() } : deck;

/** The passage that can be read now: none while another is being found. */
export const readyPassage = (deck: Deck): Option.Option<Passage> => (deck.status === "Loading" ? Option.none() : deck.passage);
