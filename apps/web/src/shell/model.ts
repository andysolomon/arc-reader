/**
 * The shell's Model and Messages: what the frame around every screen shows, and what can happen
 * to it. Schemas only, so Node can import it.
 *
 * Most of what the frame shows still belongs to the React app's stores (settings, the player,
 * toasts, the library), which the screens that haven't moved yet read and write too. The shell
 * keeps a copy of the parts it shows, the `World`, and the `world` Subscription brings each
 * change in. The stores stay the truth; the shell writes to them only through Commands.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import { UrlRequest } from "foldkit/navigation";
import { Url } from "foldkit/url";
import * as Auth from "../auth/model";
import * as Linux from "../linux/model";
import * as Settings from "../settings/model";
import * as Practice from "../practice/model";
import * as Studio from "../studio/model";

export const Breakpoint = Schema.Literals(["sm", "md", "lg"]);
export type Breakpoint = typeof Breakpoint.Type;

export const Toast = Schema.Struct({ message: Schema.String, href: Schema.NullOr(Schema.String) });

export const World = Schema.Struct({
  /** The theme in use: the one picked in Settings, or the system's until one is picked. */
  theme: Schema.String,
  themeName: Schema.String,
  scheme: Schema.Literals(["dark", "light"]),
  /** The page background for the theme, for the browser's and the phone's bars. */
  background: Schema.String,
  railOpen: Schema.Boolean,
  email: Schema.NullOr(Schema.String),
  /** Reading with the browser's own voice, by choice. */
  localVoice: Schema.Boolean,
  /** The app's own server handles sign-in (the browser app, not the iOS app's bundled files). */
  builtInProxy: Schema.Boolean,
  /** A speech server is set up, at build time or in Settings. */
  speechApi: Schema.Boolean,
  /** How much downloaded audio this device keeps, as chosen in Settings → Storage. */
  audioLimit: Schema.Union([Schema.Number, Schema.String]),
  libraryCount: Schema.Number,
  docId: Schema.NullOr(Schema.String),
  playing: Schema.Boolean,
  speed: Schema.Number,
  voiceName: Schema.String,
  focus: Schema.Boolean,
  menuOpen: Schema.Boolean,
  shortcutsOpen: Schema.Boolean,
  offline: Schema.Boolean,
  preparing: Schema.NullOr(Schema.String),
  preparationError: Schema.NullOr(Schema.String),
  speechError: Schema.NullOr(Schema.String),
  reconnecting: Schema.Boolean,
  toast: Schema.NullOr(Toast),
});
export type World = typeof World.Type;

/** A key the shell answers anywhere in the app. */
export const Shortcut = Schema.Literals([
  "CloseOverlays", "ToggleShortcuts", "SearchLibrary",
  "TogglePlayback", "Previous", "Next", "Slower", "Faster", "ToggleFocus",
]);
export type Shortcut = typeof Shortcut.Type;

/** What the player does when asked from the shell. */
export const PlayerAction = Schema.Literals([
  "toggle", "prev", "next", "slower", "faster", "toggleFocus", "closeOverlays", "toggleShortcuts", "closeShortcuts",
  "cancelPreparation", "retrySpeech", "useBrowserVoice", "dismissSpeechError", "clearOffline",
]);
export type PlayerAction = typeof PlayerAction.Type;

export const Model = Schema.Struct({
  pathname: Schema.String,
  breakpoint: Breakpoint,
  world: World,
  /** The Practice screen, while it is open. Leaving it lets go of everything it holds, the microphone too. */
  practice: Schema.Option(Practice.Model),
  /** The sign-in screen, while it is open. */
  auth: Schema.Option(Auth.Model),
  /** The Studio frame, while a Studio page is open. */
  studio: Schema.Option(Studio.Model),
  /** The Linux page, while it is open. */
  linux: Schema.Option(Linux.Model),
  /** The Settings page, while it is open. */
  settings: Schema.Option(Settings.Model),
  /** A touch screen gets bigger buttons. */
  touch: Schema.Boolean,
});
export type Model = typeof Model.Type;

export const Flags = Schema.Struct({ breakpoint: Breakpoint, world: World, touch: Schema.Boolean });
export type Flags = typeof Flags.Type;

export const Message = defineMessageUnion({
  // The browser
  RequestedUrl: { request: UrlRequest },
  ChangedUrl: { url: Url },
  ChangedBreakpoint: { breakpoint: Breakpoint },
  BecameVisible: {},

  // The stores the React app shares
  ChangedWorld: { world: World },
  ChangedLibraryElsewhere: {},
  ChangedSavedAudio: {},
  HeardAudioNotice: { message: Schema.String },

  // The user
  ClickedCycleTheme: {},
  ClickedToggleRail: {},
  ClickedAccount: {},
  ClickedRetryPreparation: {},
  ClickedPlayerAction: { action: PlayerAction },
  DismissedShortcuts: {},
  PressedShortcut: { shortcut: Shortcut },

  // Commands
  CompletedNavigate: {},
  CompletedLoad: {},
  CompletedPlayerAction: {},
  CompletedRetryPreparation: { docId: Schema.NullOr(Schema.String) },
  CompletedChangeSettings: {},
  CompletedApplyTheme: {},
  CompletedFocusSearch: {},
  CompletedShowToast: {},
  CompletedRefresh: {},
  CompletedChooseAudioLimit: {},
  LoadedPractice: { flags: Practice.Flags },
  CompletedImportShared: {},

  // Mounts
  MountedIsland: {},
  CompletedHoldShortcuts: {},

  // The Practice screen
  GotPracticeMessage: { message: Practice.Message },
  GotAuthMessage: { message: Auth.Message },
  GotStudioMessage: { message: Studio.Message },
  GotLinuxMessage: { message: Linux.Message },
  GotSettingsMessage: { message: Settings.Message },
});
export type Message = typeof Message.Type;
