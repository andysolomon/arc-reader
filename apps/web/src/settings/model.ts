/**
 * MODEL and MESSAGES for the Settings page, a child program of the Foldkit shell. The settings
 * themselves stay in the React app's settings store, which every screen reads; the page keeps a
 * copy of what it shows (`stores`) and changes it only through Commands. Storage and API usage
 * are child programs of their own (storage/, usage/).
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";
import * as Storage from "./storage/model";
import * as Usage from "./usage/model";
import { PortraitVoice } from "../studio/rerecord/model";

/** The three provider keys this ReadAloud server can hold. */
export const Provider = Schema.Literals(["llm", "jev", "gemini"]);
export type Provider = typeof Provider.Type;

/** What the server says about a key: never the key itself. Null until loaded, or when this server has no such route. */
export const KeyConfig = Schema.NullOr(Schema.Struct({
  configured: Schema.Boolean,
  source: Schema.NullOr(Schema.Literals(["saved", "env"])),
  hint: Schema.NullOr(Schema.String),
}));
export type KeyConfig = typeof KeyConfig.Type;

/** Entering, replacing or removing one key. */
export const KeyForm = Schema.Struct({ editing: Schema.Boolean, draft: Schema.String, busy: Schema.Boolean, error: Schema.String });
export type KeyForm = typeof KeyForm.Type;

export const Engine = Schema.Struct({ id: Schema.String, label: Schema.String, available: Schema.Boolean, cloning: Schema.Boolean });

/** The settings the page shows, as the settings store holds them. */
export const Values = Schema.Struct({
  theme: Schema.String,
  playerStyle: Schema.String,
  highlightStyle: Schema.String,
  composeLayout: Schema.String,
  defaultSpeed: Schema.Number,
  autoplayShare: Schema.Boolean,
  showCovers: Schema.Boolean,
  linkToasts: Schema.Boolean,
  openaiModel: Schema.String,
  wordTimings: Schema.Boolean,
  summaryModel: Schema.String,
  engine: Schema.String,
  apiKey: Schema.String,
  speechServer: Schema.String,
  speechServerKey: Schema.String,
});
export type Values = typeof Values.Type;

/** What this build and device can do, fixed while the app runs. */
export const Abilities = Schema.Struct({ openai: Schema.Boolean, speechApi: Schema.Boolean, bundled: Schema.Boolean });
export type Abilities = typeof Abilities.Type;

/** What the page shows from the shared stores. */
export const Stores = Schema.Struct({
  abilities: Abilities,
  values: Values,
  voice: PortraitVoice,
  voiceImage: Schema.NullOr(Schema.String),
  engines: Schema.Array(Engine),
  activeEngine: Schema.NullOr(Schema.String),
  hasDoc: Schema.Boolean,
  keys: Schema.Struct({ llm: KeyConfig, jev: KeyConfig, gemini: KeyConfig }),
});
export type Stores = typeof Stores.Type;

/** A setting the page changes, and its new value. */
export const SettingKey = Schema.Literals([
  "theme", "playerStyle", "highlightStyle", "composeLayout", "defaultSpeed", "autoplayShare", "showCovers", "linkToasts",
  "openaiModel", "wordTimings", "summaryModel", "engine", "speechServer", "speechServerKey",
]);
export type SettingKey = typeof SettingKey.Type;
export const SettingValue = Schema.Union([Schema.String, Schema.Number, Schema.Boolean]);

export const Model = Schema.Struct({
  /** The shared stores, from the moment the page opens (its Subscription reads them at once). */
  stores: Schema.Option(Stores),
  forms: Schema.Struct({ llm: KeyForm, jev: KeyForm, gemini: KeyForm }),
  /** The speech server fields as typed; saved when the field is left. */
  speechServerDraft: Schema.String,
  speechKeyDraft: Schema.String,
  engineBusy: Schema.Boolean,
  /** The API key was just copied; the button says so for a moment. */
  copied: Schema.Boolean,
  storage: Storage.Model,
  usage: Usage.Model,
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  // The user
  ChangedSetting: { key: SettingKey, value: SettingValue },
  ClickedDefaultVoice: {},
  ChangedSpeechServerDraft: { value: Schema.String },
  LeftSpeechServer: {},
  ChangedSpeechKeyDraft: { value: Schema.String },
  LeftSpeechKey: {},
  ClickedEngine: { id: Schema.String },
  ClickedCopyKey: {},
  ClickedReplaceKey: { provider: Provider },
  ChangedKeyDraft: { provider: Provider, draft: Schema.String },
  SubmittedKey: { provider: Provider },
  ClickedCancelKey: { provider: Provider },
  ClickedRemoveKey: { provider: Provider },

  // Subscriptions
  ChangedStores: { stores: Stores },

  // Commands
  CompletedSetting: {},
  CompletedNavigate: {},
  CompletedSelectEngine: {},
  CopiedKey: {},
  FailedCopyKey: {},
  ResetCopied: {},
  SavedKey: { provider: Provider },
  FailedSaveKey: { provider: Provider, error: Schema.String },
  RemovedKey: { provider: Provider },
  FailedRemoveKey: { provider: Provider },
  CompletedLoadKeys: {},
  CompletedShowDocs: {},
  CompletedToast: {},

  // The sections with programs of their own
  GotStorageMessage: { message: Storage.Message },
  GotUsageMessage: { message: Usage.Message },
});
export type Message = typeof Message.Type;
