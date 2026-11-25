/**
 * UPDATE and INIT for the Settings page. Pure: what it wants done comes back as a Command.
 */
import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { normalizeSpeechServer } from "../lib/speechServer";
import { CopyKey, LoadKeys, Navigate, RemoveKey, ResetCopiedLater, SaveKey, SelectEngine, SetSetting, ShowDocs, Toast } from "./commands";
import { Message, type KeyForm, type Model, type Provider } from "./model";

type Return = Update.Return<Model, Message>;

const CLOSED: KeyForm = { editing: false, draft: "", busy: false, error: "" };

/** Opening asks the server which keys it holds, and brings the docs list into view when the link back asked for it. */
export const init = (): Update.Return<Model, Message> => ({
  model: { stores: Option.none(), forms: { llm: CLOSED, jev: CLOSED, gemini: CLOSED }, speechServerDraft: "", speechKeyDraft: "", engineBusy: false, copied: false },
  commands: [LoadKeys(), ShowDocs()],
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
    MountedSlot: () => ({ model }),
  });
