/**
 * SUBSCRIPTIONS for Settings → API usage & spending: the ledger, read again when speech is
 * recorded here or in another tab, when the window comes back, and each minute (the month turns).
 */
import { Subscription } from "foldkit";
import { hasApi, hasFish, hasOpenAI, hasPhonon } from "../../engine/providers";
import { monthKey } from "../../lib/dates";
import { getUsageSnapshot, USAGE_EVENT, USAGE_KEY } from "../../lib/usage";
import { listening } from "../../shell/listen";
import { useSettings } from "../../state/settings";
import { Message, type Ledger, type Model } from "./model";

export function readLedger(): Ledger {
  const snapshot = getUsageSnapshot();
  return {
    rows: snapshot.rows.map(({ day, provider, model, requests, characters, bytes, audioSeconds, inputTokens, outputTokens, costUsd, pricing, legacy }) =>
      ({ day, provider, model, requests, characters, bytes, audioSeconds, inputTokens, outputTokens, costUsd, pricing, legacy })),
    storageError: snapshot.storageError,
    currentMonth: monthKey(),
    configured: { openai: hasOpenAI(), fish: hasFish(), voicestudio: hasApi(), phonon: hasPhonon() },
  };
}

export const subscriptions = Subscription.make<Model, Message>()(() => ({
  usageLedger: Subscription.persistentEntry(listening<Message>((emit) => {
    let last = "";
    const check = () => {
      const ledger = readLedger();
      const key = JSON.stringify(ledger);
      if (key === last) return;
      last = key;
      emit(Message.ChangedLedger({ ledger }));
    };
    const onStorage = (event: StorageEvent) => { if (event.key === USAGE_KEY || event.key === null) check(); };
    window.addEventListener(USAGE_EVENT, check);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 60_000);
    // A key set or removed in Settings changes which providers show as configured.
    const stop = useSettings.subscribe(check);
    check();
    return () => {
      window.removeEventListener(USAGE_EVENT, check);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", check);
      window.clearInterval(timer);
      stop();
    };
  })),
}));
