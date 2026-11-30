/**
 * COMMANDS: every side effect the shell asks for. Most are calls into the React app's stores,
 * which stay the truth while screens that read them are still React; each ends in a Message,
 * so none can fail.
 */
import { Effect, Schema } from "effect";
import { Command } from "foldkit";
import { applyTheme, getTheme, THEMES, type ThemeId } from "@readaloud/tokens";
import { dayOf } from "@readaloud/practice/score";
import { chooseAudioLimit } from "../lib/db";
import { syncStatusBar } from "../lib/native";
import { isAudioLimitChoice } from "../lib/audioLimit";
import { PROGRESS_KEY } from "../practice/commands";
import { useBooks } from "../state/books";
import { useLibrary } from "../state/library";
import { usePlayer } from "../state/player";
import { usePreparation } from "../state/preparation";
import { useSettings } from "../state/settings";
import { toast } from "../state/toast";
import { useVoices } from "../state/voices";
import { fetchReadable, hostOf } from "../lib/fetchUrl";
import { listenTo, openDocument } from "../lib/openDoc";
import { EXPLAIN_MS, ReadError } from "../lib/readError";
import { importPage, isContentsPage } from "../state/books";
import { navigate } from "./history";
import { navigateFunction } from "./react/router";
import { Message, PlayerAction } from "./model";
import { FOCUS_SEARCH_EVENT } from "./shortcuts";

/** Another page of the app, as a new history entry or in place of this one. */
export const NavigateTo = Command.define("NavigateTo", {
  args: { path: Schema.String, replace: Schema.Boolean },
  messages: [Message.CompletedNavigate],
  execute: ({ path, replace }) => Effect.sync(() => { navigate(path, { replace }); return Message.CompletedNavigate(); }),
});

/** Leave the app for `href`, or load a page of this server that is not one of the app's. */
export const Load = Command.define("Load", {
  args: { href: Schema.String },
  messages: [Message.CompletedLoad],
  execute: ({ href }) => Effect.sync(() => { window.location.assign(href); return Message.CompletedLoad(); }),
});

/** What each player action does to the player's store. */
const ACTIONS: Record<PlayerAction, () => void> = {
  toggle: () => usePlayer.getState().toggle(),
  prev: () => usePlayer.getState().prev(),
  next: () => usePlayer.getState().next(),
  slower: () => usePlayer.getState().nudgeSpeed(-0.25),
  faster: () => usePlayer.getState().nudgeSpeed(0.25),
  toggleFocus: () => usePlayer.getState().setFocus(!usePlayer.getState().focus),
  closeOverlays: () => usePlayer.setState({ focus: false, shortcutsOpen: false, menuOpen: false }),
  toggleShortcuts: () => usePlayer.getState().setShortcutsOpen(!usePlayer.getState().shortcutsOpen),
  closeShortcuts: () => usePlayer.getState().setShortcutsOpen(false),
  cancelPreparation: () => usePlayer.getState().cancelPreparation(),
  retrySpeech: () => usePlayer.getState().retrySpeech(),
  useBrowserVoice: () => usePlayer.getState().useBrowserVoice(),
  dismissSpeechError: () => usePlayer.getState().dismissSpeechError(),
  clearOffline: () => usePlayer.getState().clearOffline(),
};

export const RunPlayerAction = Command.define("RunPlayerAction", {
  args: { action: PlayerAction },
  messages: [Message.CompletedPlayerAction],
  execute: ({ action }) => Effect.sync(() => { ACTIONS[action](); return Message.CompletedPlayerAction(); }),
});

/** Prepare the document again; when it opens, the shell shows it. */
export const RetryPreparation = Command.define("RetryPreparation", {
  messages: [Message.CompletedRetryPreparation],
  execute: Effect.promise(() => usePlayer.getState().retryPreparation()).pipe(
    Effect.map((opened) => Message.CompletedRetryPreparation({ docId: opened ? usePlayer.getState().doc?.id ?? null : null })),
    Effect.catch(() => Effect.succeed(Message.CompletedRetryPreparation({ docId: null }))),
  ),
});

/** The next theme in the list, saved in Settings. */
export const CycleTheme = Command.define("CycleTheme", {
  args: { current: Schema.String },
  messages: [Message.CompletedChangeSettings],
  execute: ({ current }) => Effect.sync(() => {
    const i = THEMES.findIndex((theme) => theme.id === current);
    useSettings.getState().set("theme", THEMES[(i + 1) % THEMES.length]!.id);
    return Message.CompletedChangeSettings();
  }),
});

export const SetRailOpen = Command.define("SetRailOpen", {
  args: { open: Schema.Boolean },
  messages: [Message.CompletedChangeSettings],
  execute: ({ open }) => Effect.sync(() => { useSettings.getState().set("railOpen", open); return Message.CompletedChangeSettings(); }),
});

/** Paint the page in a theme, with the browser's and the phone's bars to match. */
export const ApplyTheme = Command.define("ApplyTheme", {
  args: { id: Schema.String },
  messages: [Message.CompletedApplyTheme],
  execute: ({ id }) => Effect.sync(() => {
    const theme = getTheme(id);
    applyTheme(theme.id as ThemeId);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.colors.bg);
    void syncStatusBar(theme.scheme, theme.colors.bg);
    return Message.CompletedApplyTheme();
  }),
});

/** Put the cursor in the Library's search, once the Library is on screen. */
export const FocusLibrarySearch = Command.define("FocusLibrarySearch", {
  messages: [Message.CompletedFocusSearch],
  execute: Effect.sleep("60 millis").pipe(Effect.andThen(Effect.sync(() => {
    window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT));
    return Message.CompletedFocusSearch();
  }))),
});

export const ShowToast = Command.define("ShowToast", {
  args: { message: Schema.String, ms: Schema.Number },
  messages: [Message.CompletedShowToast],
  execute: ({ message, ms }) => Effect.sync(() => { toast(message, ms); return Message.CompletedShowToast(); }),
});

/** A store call that may fail quietly: the next one tries again. */
const quietly = (work: () => unknown) =>
  Effect.tryPromise(async () => { await work(); }).pipe(Effect.ignore, Effect.as(Message.CompletedRefresh()));

/** What the documents show (how far through, whether finished) moves elsewhere: catch up. */
export const RefreshLibrary = Command.define("RefreshLibrary", {
  messages: [Message.CompletedRefresh],
  execute: quietly(() => useLibrary.getState().refresh()),
});

/** The voices this device and the servers offer. */
export const LoadVoices = Command.define("LoadVoices", {
  messages: [Message.CompletedRefresh],
  execute: quietly(() => useVoices.getState().load()),
});

/** iOS aborts requests while the app is in the background, which can leave saved voices unnamed. */
export const ReloadUnnamedVoices = Command.define("ReloadUnnamedVoices", {
  messages: [Message.CompletedRefresh],
  execute: quietly(() => {
    if (!useVoices.getState().voices.some((voice) => voice.kind === "profile")) return useVoices.getState().loadServer();
  }),
});

/** Chapters the server is adding show their progress, even for a book asked for before the app was last open. */
export const WatchBooks = Command.define("WatchBooks", {
  messages: [Message.CompletedRefresh],
  execute: quietly(() => useBooks.getState().watch()),
});

/** Another device changed the library: its documents, and the audio prepared for them. */
export const RefreshShared = Command.define("RefreshShared", {
  messages: [Message.CompletedRefresh],
  execute: quietly(async () => {
    void useLibrary.getState().refresh();
    await usePreparation.getState().refreshShared();
    await useLibrary.getState().refresh();
  }),
});

/** Keep as much audio as chosen in Settings → Storage. */
export const ChooseAudioLimit = Command.define("ChooseAudioLimit", {
  args: { limit: Schema.Union([Schema.Number, Schema.String]) },
  messages: [Message.CompletedChooseAudioLimit],
  execute: ({ limit }) =>
    Effect.tryPromise(() => (isAudioLimitChoice(limit) ? chooseAudioLimit(limit) : Promise.resolve())).pipe(
      Effect.ignore, Effect.as(Message.CompletedChooseAudioLimit())),
});

const stored = (): unknown => {
  try { return JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null"); } catch { return null; }
};

/** What the Practice screen starts from: the readers' saved progress, and today's date. */
export const LoadPractice = Command.define("LoadPractice", {
  messages: [Message.LoadedPractice],
  execute: Effect.sync(() => Message.LoadedPractice({ flags: { stored: stored(), today: dayOf(Date.now()) } })),
});

/**
 * What the share sheet sent (/read/new?title=&text=&url=): a link is fetched and read, text is
 * kept as it came, and either opens in the Reader in place of the share page. It plays at once
 * only with "Auto-play on share" on, and a book's contents page always waits. Nothing shared, or
 * a link that can't be read, goes back to the front door.
 */
export const ImportShared = Command.define("ImportShared", {
  args: { search: Schema.String },
  messages: [Message.CompletedImportShared],
  execute: ({ search }) =>
    Effect.promise(async () => {
      const params = new URLSearchParams(search);
      const open = useSettings.getState().autoplayShare ? listenTo : openDocument;
      const text = params.get("text")?.trim() ?? "";
      const title = params.get("title")?.trim() || undefined;
      let url = params.get("url")?.trim() ?? "";
      if (!url && /^https?:\/\/\S+$/i.test(text)) url = text;
      try {
        if (url) {
          toast(`Fetching ${hostOf(url)}…`);
          const page = await fetchReadable(url);
          const rec = await importPage(page, { source: "share", title });
          await (isContentsPage(page) ? openDocument : open)(rec, navigateFunction, { resume: false, replace: true });
        } else if (text) {
          const rec = await useLibrary.getState().create({ text, title, source: "share", domain: "Shared" });
          await open(rec, navigateFunction, { resume: false, replace: true });
        } else {
          navigate("/", { replace: true });
        }
      } catch (error) {
        if (error instanceof ReadError) toast(error.message, EXPLAIN_MS);
        else toast("Couldn't read what was shared");
        navigate("/", { replace: true });
      }
    }).pipe(Effect.as(Message.CompletedImportShared())),
});
