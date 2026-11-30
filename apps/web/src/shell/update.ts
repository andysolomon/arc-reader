/**
 * UPDATE and INIT for the shell. Pure: everything it wants done comes back as a Command.
 */
import { Option } from "effect";
import { Command, Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import type { Url } from "foldkit/url";
import type { MicService } from "@readaloud/practice/mic";
import type { Services as StudioServices } from "../studio/update";
import type * as AuthModel from "../auth/model";
import type * as LinuxModel from "../linux/model";
import * as Linux from "../linux/update";
import type * as SettingsModel from "../settings/model";
import * as Settings from "../settings/update";
import * as Auth from "../auth/update";
import type * as PracticeModel from "../practice/model";
import * as Practice from "../practice/update";
import type * as StudioModel from "../studio/model";
import { toolOf } from "../studio/tools";
import * as Studio from "../studio/update";
import {
  ApplyTheme, ChooseAudioLimit, CycleTheme, FocusLibrarySearch, ImportShared, Load, LoadPractice, LoadVoices, NavigateTo, RefreshLibrary,
  RefreshShared, ReloadUnnamedVoices, RetryPreparation, RunPlayerAction, SetRailOpen, ShowToast, WatchBooks,
} from "./commands";
import { Message, type Flags, type Model, type PlayerAction, type Shortcut } from "./model";
import { isAuth, isLibrary, isLinux, isPage, isPractice, isSettings, isShare, isStudio } from "./routes";

type Return = Update.Return<Model, Message, MicService | StudioServices>;

/** How long a note about saved audio stays up. */
const AUDIO_NOTICE_MS = 6000;

// What the frame shows --------------------------------------------------------------------------

/** The sidebar, from 640px, unless a document fills the screen or the page is the sign-in. */
export const showRail = (model: Model) => !model.world.focus && !isAuth(model.pathname) && model.breakpoint !== "sm";
/** The bar of screens along a phone's foot, on the same terms. */
export const showTabs = (model: Model) => !model.world.focus && !isAuth(model.pathname) && model.breakpoint === "sm";

/** The toast clears whatever sits at the bottom: the player, and on a phone the bar of screens under it. */
export const toastOffset = (model: Model) => {
  const playing = model.world.docId !== null;
  if (isAuth(model.pathname)) return 24;
  if (model.breakpoint === "sm") return playing ? 184 : 96;
  return playing ? 156 : 24;
};

const searchOf = (url: Url) => Option.getOrElse(url.search, () => "");

const pathOf = (url: Url) =>
  url.pathname + Option.match(url.search, { onNone: () => "", onSome: (search) => `?${search}` }) + Option.match(url.hash, { onNone: () => "", onSome: (hash) => `#${hash}` });

// The Practice screen ---------------------------------------------------------------------------

const toPractice = (message: PracticeModel.Message) => Message.GotPracticeMessage({ message });

const foldPractice = Update.foldChild({
  update: Practice.update,
  read: (model: Model) => model.practice,
  write: (model: Model, practice: PracticeModel.Model) => modifyFields(model, { practice: () => Option.some(practice) }),
  toParentMessage: toPractice,
});

// The sign-in screen ---------------------------------------------------------------------------

const toAuth = (message: AuthModel.Message) => Message.GotAuthMessage({ message });

const foldAuth = Update.foldChild({
  update: Auth.update,
  read: (model: Model) => model.auth,
  write: (model: Model, auth: AuthModel.Model) => modifyFields(model, { auth: () => Option.some(auth) }),
  toParentMessage: toAuth,
});

// The Linux page --------------------------------------------------------------------------------

const foldLinux = Update.foldChild({
  update: Linux.update,
  read: (model: Model) => model.linux,
  write: (model: Model, linux: LinuxModel.Model) => modifyFields(model, { linux: () => Option.some(linux) }),
  toParentMessage: (message: LinuxModel.Message) => Message.GotLinuxMessage({ message }),
});

// The Settings page -----------------------------------------------------------------------------

const toSettings = (message: SettingsModel.Message) => Message.GotSettingsMessage({ message });

const foldSettings = Update.foldChild({
  update: Settings.update,
  read: (model: Model) => model.settings,
  write: (model: Model, settings: SettingsModel.Model) => modifyFields(model, { settings: () => Option.some(settings) }),
  toParentMessage: toSettings,
});

// The Studio frame -------------------------------------------------------------------------------

const toStudio = (message: StudioModel.Message) => Message.GotStudioMessage({ message });

const foldStudio = Update.foldChild({
  update: Studio.update,
  read: (model: Model) => model.studio,
  write: (model: Model, studio: StudioModel.Model) => modifyFields(model, { studio: () => Option.some(studio) }),
  toParentMessage: toStudio,
});

/**
 * Arriving at a page: an unknown one goes back to the front door, Practice, sign-in and Studio
 * start afresh, and what the share sheet sent is imported. Moving between Studio's tools keeps
 * its frame.
 */
function arrive(model: Model, url: Url): Return {
  const { pathname } = url;
  if (!isPage(pathname)) return { model: modifyFields(model, { pathname: () => pathname }), commands: [NavigateTo({ path: "/", replace: true })] };
  const entering = isPractice(pathname) && !isPractice(model.pathname);
  const next = modifyFields(model, {
    pathname: () => pathname,
    practice: (practice) => (isPractice(pathname) ? practice : Option.none()),
    // Sign-in starts from the address already given; it has nothing to load.
    auth: (auth) => (!isAuth(pathname) ? Option.none() : Option.isSome(auth) ? auth : Option.some(Auth.init({ email: model.world.email ?? "", builtInProxy: model.world.builtInProxy }).model)),
    linux: (linux) => (!isLinux(pathname) ? Option.none() : Option.isSome(linux) ? linux : Option.some(Linux.init())),
    settings: (settings) => (isSettings(pathname) ? settings : Option.none()),
    studio: (studio) => {
      if (!isStudio(pathname) || Option.isNone(studio)) return isStudio(pathname) ? studio : Option.none();
      return studio;
    },
  });
  // Studio asks VoiceStudio what it is ready for as it opens.
  // Settings asks the server about its keys as it opens.
  const opened = isSettings(pathname) && Option.isNone(next.settings)
    ? Update.foldChildInit(Settings.init(), { toParentModel: (s: SettingsModel.Model) => modifyFields(next, { settings: () => Option.some(s) }), toParentMessage: toSettings })
    : { model: next, commands: [] };
  const settingsCommands = opened.commands ?? [];
  const afterSettings = opened.model;
  const studio = isStudio(pathname) && Option.isNone(afterSettings.studio)
    ? Update.foldChildInit(Studio.init({ touch: model.touch, tool: toolOf(pathname), search: searchOf(url) }), { toParentModel: (opened: StudioModel.Model) => modifyFields(afterSettings, { studio: () => Option.some(opened) }), toParentMessage: toStudio })
    : Option.isSome(afterSettings.studio)
      // Studio follows the page to another tool, which may need to load what it shows.
      ? (() => {
        const reflected = Studio.reflectTool(afterSettings.studio.value, toolOf(pathname), searchOf(url));
        return {
          model: reflected.model === afterSettings.studio.value ? afterSettings : modifyFields(afterSettings, { studio: () => Option.some(reflected.model) }),
          commands: (reflected.commands ?? []).map((command) => Command.mapMessage(command, toStudio)),
        };
      })()
      : { model: afterSettings, commands: [] };
  const moved = pathname !== model.pathname;
  return {
    model: studio.model,
    commands: [
      ...settingsCommands,
      ...(studio.commands ?? []),
      ...(entering ? [LoadPractice()] : []),
      ...(moved && isShare(pathname) ? [ImportShared({ search: Option.getOrElse(url.search, () => "") })] : []),
      // The sidebar lists how far through each document is, which moves while you read.
      ...(moved && showRail(next) && next.world.railOpen ? [RefreshLibrary()] : []),
    ],
  };
}

// Keys -----------------------------------------------------------------------------------------

const SHORTCUT_ACTIONS: Record<Exclude<Shortcut, "CloseOverlays" | "SearchLibrary">, PlayerAction> = {
  ToggleShortcuts: "toggleShortcuts",
  TogglePlayback: "toggle",
  Previous: "prev",
  Next: "next",
  Slower: "slower",
  Faster: "faster",
  ToggleFocus: "toggleFocus",
};

function pressed(model: Model, shortcut: Shortcut): Return {
  switch (shortcut) {
    // Esc in the keyboard sheet closes only the sheet.
    case "CloseOverlays":
      return { model, commands: [RunPlayerAction({ action: model.world.shortcutsOpen ? "closeShortcuts" : "closeOverlays" })] };
    case "SearchLibrary":
      return { model, commands: [...(isLibrary(model.pathname) ? [] : [NavigateTo({ path: "/library", replace: false })]), FocusLibrarySearch()] };
    default:
      return { model, commands: [RunPlayerAction({ action: SHORTCUT_ACTIONS[shortcut] })] };
  }
}

// UPDATE ----------------------------------------------------------------------------------------

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    // The browser
    RequestedUrl: ({ request }) =>
      request._tag === "External"
        ? { model, commands: [Load({ href: request.href })] }
        // A link to the server that is not a page of the app (a download, an API answer) loads as it always did.
        : isPage(request.url.pathname)
          ? { model, commands: [NavigateTo({ path: pathOf(request.url), replace: false })] }
          : { model, commands: [Load({ href: pathOf(request.url) })] },
    ChangedUrl: ({ url }) => arrive(model, url),
    ChangedBreakpoint: ({ breakpoint }) => {
      const next = modifyFields(model, { breakpoint: () => breakpoint });
      return { model: next, commands: !showRail(model) && showRail(next) && next.world.railOpen ? [RefreshLibrary()] : [] };
    },
    BecameVisible: () => ({ model, commands: [ReloadUnnamedVoices(), WatchBooks()] }),

    // The stores
    ChangedWorld: ({ world }) => {
      const next = modifyFields(model, { world: () => world });
      return {
        model: next,
        commands: [
          ...(world.theme !== model.world.theme ? [ApplyTheme({ id: world.theme })] : []),
          ...(world.audioLimit !== model.world.audioLimit ? [ChooseAudioLimit({ limit: world.audioLimit })] : []),
          ...(world.railOpen && !model.world.railOpen && showRail(next) ? [RefreshLibrary()] : []),
        ],
      };
    },
    ChangedLibraryElsewhere: () => ({ model, commands: [RefreshShared()] }),
    ChangedSavedAudio: () => ({ model, commands: [RefreshLibrary()] }),
    HeardAudioNotice: ({ message }) => ({ model, commands: [ShowToast({ message, ms: AUDIO_NOTICE_MS })] }),

    // The user
    ClickedCycleTheme: () => ({ model, commands: [CycleTheme({ current: model.world.theme })] }),
    ClickedToggleRail: () => ({ model, commands: [SetRailOpen({ open: !model.world.railOpen })] }),
    ClickedAccount: () => ({ model, commands: [NavigateTo({ path: "/auth", replace: false })] }),
    ClickedRetryPreparation: () => ({ model, commands: [RetryPreparation()] }),
    ClickedPlayerAction: ({ action }) => ({ model, commands: [RunPlayerAction({ action })] }),
    DismissedShortcuts: () => ({ model, commands: [RunPlayerAction({ action: "closeShortcuts" })] }),
    PressedShortcut: ({ shortcut }) => pressed(model, shortcut),

    // Commands
    CompletedNavigate: () => ({ model }),
    CompletedLoad: () => ({ model }),
    CompletedPlayerAction: () => ({ model }),
    CompletedRetryPreparation: ({ docId }) => ({ model, commands: docId === null ? [] : [NavigateTo({ path: `/read/${docId}`, replace: false })] }),
    CompletedChangeSettings: () => ({ model }),
    CompletedApplyTheme: () => ({ model }),
    CompletedFocusSearch: () => ({ model }),
    CompletedShowToast: () => ({ model }),
    CompletedRefresh: () => ({ model }),
    CompletedChooseAudioLimit: () => ({ model }),
    CompletedImportShared: () => ({ model }),
    // Practice may have been left, or already started, by the time its progress is read.
    LoadedPractice: ({ flags }) =>
      isPractice(model.pathname) && Option.isNone(model.practice)
        ? Update.foldChildInit(Practice.init(flags), {
          toParentModel: (practice: PracticeModel.Model) => modifyFields(model, { practice: () => Option.some(practice) }),
          toParentMessage: toPractice,
        })
        : { model },

    // Mounts
    MountedIsland: () => ({ model }),
    CompletedHoldShortcuts: () => ({ model }),

    // The Practice screen
    GotPracticeMessage: ({ message }) => foldPractice(model, message),
    GotAuthMessage: ({ message }) => foldAuth(model, message),
    GotStudioMessage: ({ message }) => foldStudio(model, message),
    GotLinuxMessage: ({ message }) => foldLinux(model, message),
    GotSettingsMessage: ({ message }) => foldSettings(model, message),
  });

// INIT ------------------------------------------------------------------------------------------

export function init(flags: Flags, url: Url): Return {
  const model: Model = { pathname: "", breakpoint: flags.breakpoint, world: flags.world, practice: Option.none(), auth: Option.none(), studio: Option.none(), linux: Option.none(), settings: Option.none(), touch: flags.touch };
  const arrived = arrive(model, url);
  const commands = [
    ApplyTheme({ id: flags.world.theme }),
    LoadVoices(),
    WatchBooks(),
    ChooseAudioLimit({ limit: flags.world.audioLimit }),
    ...(arrived.commands ?? []),
  ];
  return { model: arrived.model, commands: commands.some((command) => command.name === "RefreshLibrary") ? commands : [RefreshLibrary(), ...commands] };
}
