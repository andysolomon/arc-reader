/**
 * SUBSCRIPTIONS for the Settings page: the shared stores it shows (settings, voices, the player,
 * the three key stores, portrait pictures), copied in whenever they change; and those of the
 * Storage and API usage sections.
 */
import { Option } from "effect";
import { Subscription } from "foldkit";
import { getTheme, systemTheme } from "@readaloud/tokens";
import { voiceAvatarIdentity } from "@readaloud/ui/portraits";
import { hasApi, hasOpenAI } from "../engine/providers";
import { isBundledApp } from "../lib/native";
import { listening } from "../shell/listen";
import { useAvatars } from "../state/avatars";
import { useGemini, useJev, useLlm } from "../state/llm";
import { usePlayer } from "../state/player";
import { useSettings } from "../state/settings";
import { getVoice, useVoices } from "../state/voices";
import { Message, type Model, type Stores } from "./model";
import * as Storage from "./storage/subscriptions";
import * as Usage from "./usage/subscriptions";

export function readStores(): Stores {
  const s = useSettings.getState();
  const voices = useVoices.getState();
  const voice = getVoice(s.voice);
  const portrait = { id: voice.id, name: voice.name, hue: voice.hue, engine: voice.engine, tags: voice.tags, kind: voice.kind, description: voice.description, gender: voice.gender, age: voice.age, archetype: voice.archetype };
  return {
    abilities: { openai: hasOpenAI(), speechApi: hasApi(), bundled: isBundledApp() },
    values: {
      theme: getTheme(s.theme ?? systemTheme()).id, playerStyle: s.playerStyle, highlightStyle: s.highlightStyle, composeLayout: s.composeLayout,
      defaultSpeed: s.defaultSpeed, autoplayShare: s.autoplayShare, showCovers: s.showCovers, linkToasts: s.linkToasts, openaiModel: s.openaiModel,
      wordTimings: s.wordTimings, summaryModel: s.summaryModel, engine: s.engine, apiKey: s.apiKey, speechServer: s.speechServer, speechServerKey: s.speechServerKey,
    },
    voice: portrait,
    voiceImage: useAvatars.getState().entries[voiceAvatarIdentity(portrait)]?.url ?? null,
    engines: voices.engines.map(({ id, label, available, cloning }) => ({ id, label, available, cloning })),
    activeEngine: voices.activeEngine,
    hasDoc: !!usePlayer.getState().doc,
    keys: { llm: useLlm.getState().config, jev: useJev.getState().config, gemini: useGemini.getState().config },
  };
}

const page = Subscription.make<Model, Message>()(() => ({
  settingsStores: Subscription.persistentEntry(listening<Message>((emit) => {
    let last = "";
    const check = () => {
      const stores = readStores();
      const key = JSON.stringify(stores);
      if (key === last) return;
      last = key;
      emit(Message.ChangedStores({ stores }));
    };
    const stops = [useSettings, useVoices, usePlayer, useLlm, useJev, useGemini, useAvatars].map((store) => store.subscribe(check));
    check();
    return () => { for (const stop of stops) stop(); };
  })),
}));

export const subscriptions = Subscription.aggregate(
  page,
  Subscription.lift(Storage.subscriptions)<Model, Message>({ read: (model) => Option.some(model.storage), toParentMessage: (message) => Message.GotStorageMessage({ message }) }),
  Subscription.lift(Usage.subscriptions)<Model, Message>({ read: (model) => Option.some(model.usage), toParentMessage: (message) => Message.GotUsageMessage({ message }) }),
);
