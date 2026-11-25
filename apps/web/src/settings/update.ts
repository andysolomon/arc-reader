/**
 * UPDATE and INIT for the Settings page. Pure: what it wants done comes back as a Command.
 */
import { Option } from "effect";
import { Command, Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { normalizeSpeechServer } from "../lib/speechServer";
import { CopyKey, LoadKeys, Navigate, RemoveKey, ResetCopiedLater, SaveKey, SelectEngine, SetSetting, ShowDocs, Toast } from "./commands";
import { Message, type KeyForm, type Model, type Provider } from "./model";
import type * as StorageModel from "./storage/model";
import * as Storage from "./storage/update";
import type * as UsageModel from "./usage/model";
import * as Usage from "./usage/update";

type Return = Update.Return<Model, Message>;

const CLOSED: KeyForm = { editing: false, draft: "", busy: false, error: "" };

const toStorage = (message: StorageModel.Message) => Message.GotStorageMessage({ message });
const toUsage = (message: UsageModel.Message) => Message.GotUsageMessage({ message });

/** Opening asks the server which keys it holds, brings the docs list into view when the link back asked for it, and measures storage. */
export const init = (): Update.Return<Model, Message> => {
  const storage = Storage.init();
  const model: Model = {
    stores: Option.none(), forms: { llm: CLOSED, jev: CLOSED, gemini: CLOSED }, speechServerDraft: "", speechKeyDraft: "", engineBusy: false, copied: false,
    storage: storage.model, usage: Usage.init(),
  };
  return { model, commands: [LoadKeys(), ShowDocs(), ...(storage.commands ?? []).map((command) => Command.mapMessage(command, toStorage))] };
};

const foldStorage = Update.foldChild({
  update: Storage.update,
  read: (model: Model) => Option.some(model.storage),
  write: (model: Model, storage: StorageModel.Model) => modifyFields(model, { storage: () => storage }),
  toParentMessage: toStorage,
});

const foldUsage = Update.foldChild({
  update: Usage.update,
  read: (model: Model) => Option.some(model.usage),
  write: (model: Model, usage: UsageModel.Model) => modifyFields(model, { usage: () => usage }),
  toParentMessage: toUsage,
});

const form = (model: Model, provider: Provider, change: (form: KeyForm) => KeyForm): Model =>
  modifyFields(model, { forms: (forms) => ({ ...forms, [provider]: change(forms[provider]) }) });

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ChangedStores: ({ stores }) => {
      const before = Option.getOrUndefined(model.stores)?.values;
      const after = stores.values;
      // The speech server fields follow the store when it changes, as they do on first load.
      return {
        model: modifyFields(model, {
          stores: () => Option.some(stores),
          speechServerDraft: (draft) => (before?.speechServer === after.speechServer ? draft : after.speechServer),
          speechKeyDraft: (draft) => (before?.speechServerKey === after.speechServerKey ? draft : after.speechServerKey),
        }),
      };
    },

    ChangedSetting: ({ key, value }) => ({ model, commands: [SetSetting({ key, value })] }),
    ClickedDefaultVoice: () => ({ model, commands: [Navigate({ path: "/voices" })] }),

    ChangedSpeechServerDraft: ({ value }) => ({ model: modifyFields(model, { speechServerDraft: () => value }) }),
    LeftSpeechServer: () => {
      const saved = Option.match(model.stores, { onNone: () => "", onSome: (stores) => stores.values.speechServer });
      const next = normalizeSpeechServer(model.speechServerDraft);
      if (model.speechServerDraft.trim() && !next) {
        return { model: modifyFields(model, { speechServerDraft: () => saved }), commands: [Toast({ message: "Use an http or https address" })] };
      }
      return { model: modifyFields(model, { speechServerDraft: () => next }), commands: next === saved ? [] : [SetSetting({ key: "speechServer", value: next })] };
    },
    ChangedSpeechKeyDraft: ({ value }) => ({ model: modifyFields(model, { speechKeyDraft: () => value }) }),
    LeftSpeechKey: () => {
      const saved = Option.match(model.stores, { onNone: () => "", onSome: (stores) => stores.values.speechServerKey });
      const next = model.speechKeyDraft.trim();
      return { model: modifyFields(model, { speechKeyDraft: () => next }), commands: next === saved ? [] : [SetSetting({ key: "speechServerKey", value: next })] };
    },

    ClickedEngine: ({ id }) => {
      const active = Option.match(model.stores, { onNone: () => null, onSome: (stores) => stores.activeEngine });
      return model.engineBusy || active === id ? { model } : { model: modifyFields(model, { engineBusy: () => true }), commands: [SelectEngine({ id })] };
    },
    CompletedSelectEngine: () => ({ model: modifyFields(model, { engineBusy: () => false }) }),

    ClickedCopyKey: () => Option.match(model.stores, { onNone: () => ({ model }), onSome: (stores) => ({ model, commands: [CopyKey({ key: stores.values.apiKey })] }) }),
    CopiedKey: () => ({ model: modifyFields(model, { copied: () => true }), commands: [ResetCopiedLater()] }),
    FailedCopyKey: () => ({ model }),
    ResetCopied: () => ({ model: modifyFields(model, { copied: () => false }) }),

    ClickedReplaceKey: ({ provider }) => ({ model: form(model, provider, (f) => ({ ...f, editing: true })) }),
    ChangedKeyDraft: ({ provider, draft }) => ({ model: form(model, provider, (f) => ({ ...f, draft })) }),
    SubmittedKey: ({ provider }) => {
      const current = model.forms[provider];
      if (current.busy || !current.draft.trim()) return { model };
      return { model: form(model, provider, (f) => ({ ...f, busy: true, error: "" })), commands: [SaveKey({ provider, key: current.draft })] };
    },
    SavedKey: ({ provider }) => ({ model: form(model, provider, () => CLOSED) }),
    FailedSaveKey: ({ provider, error }) => ({ model: form(model, provider, (f) => ({ ...f, busy: false, error })) }),
    ClickedCancelKey: ({ provider }) => ({ model: form(model, provider, () => CLOSED) }),
    ClickedRemoveKey: ({ provider }) =>
      model.forms[provider].busy ? { model } : { model: form(model, provider, (f) => ({ ...f, busy: true })), commands: [RemoveKey({ provider })] },
    RemovedKey: ({ provider }) => ({ model: form(model, provider, (f) => ({ ...f, busy: false })) }),
    FailedRemoveKey: ({ provider }) => ({ model: form(model, provider, (f) => ({ ...f, busy: false })) }),

    CompletedSetting: () => ({ model }),
    CompletedNavigate: () => ({ model }),
    CompletedLoadKeys: () => ({ model }),
    CompletedShowDocs: () => ({ model }),
    CompletedToast: () => ({ model }),
    GotStorageMessage: ({ message }) => foldStorage(model, message),
    GotUsageMessage: ({ message }) => foldUsage(model, message),
  });
