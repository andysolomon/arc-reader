/**
 * COMMANDS for the Settings page. Each ends in a Message, including when it fails.
 */
import { Effect, Schema } from "effect";
import { Command } from "foldkit";
import { writeClipboardText } from "../lib/clipboard";
import { DOCS_SECTION } from "../lib/docs";
import { STUDIO_TIMEOUT, jsonBody, studioJson } from "../lib/studio";
import { navigate } from "../shell/history";
import { useGemini, useJev, useLlm } from "../state/llm";
import { usePlayer } from "../state/player";
import { useSettings, type Settings } from "../state/settings";
import { toast } from "../state/toast";
import { useVoices } from "../state/voices";
import { Message, Provider, SettingKey, SettingValue } from "./model";

const STORES = { llm: useLlm, jev: useJev, gemini: useGemini } as const;
/** The provider's name, as the page writes it ("OpenCode Go API key"). */
export const PROVIDER_NAMES = { llm: "OpenCode Go", jev: "TypeSafe", gemini: "Gemini" } as const;

/** Save one setting. The default speed also applies to what is playing; a new speech server reloads the voices. */
export const SetSetting = Command.define("SetSetting", {
  args: { key: SettingKey, value: SettingValue },
  messages: [Message.CompletedSetting],
  execute: ({ key, value }) => Effect.sync(() => {
    useSettings.getState().set(key as keyof Settings, value as never);
    if (key === "defaultSpeed" && typeof value === "number") usePlayer.getState().setSpeed(value);
    if (key === "speechServer") void useVoices.getState().load();
    return Message.CompletedSetting();
  }),
});

export const Navigate = Command.define("SettingsNavigate", {
  args: { path: Schema.String },
  messages: [Message.CompletedNavigate],
  execute: ({ path }) => Effect.sync(() => { navigate(path); return Message.CompletedNavigate(); }),
});

/** Ask VoiceStudio to speak saved voices with another engine, then reload the voices. */
export const SelectEngine = Command.define("SelectEngine", {
  args: { id: Schema.String },
  messages: [Message.CompletedSelectEngine],
  execute: ({ id }) =>
    Effect.tryPromise(async () => {
      await studioJson("/engines/select", { ...jsonBody({ family: "tts", backend_id: id }), timeoutMs: STUDIO_TIMEOUT.work });
      await useVoices.getState().load();
    }).pipe(
      Effect.catch((error) => Effect.sync(() => toast(error.cause instanceof Error ? error.cause.message : "Couldn't switch engines."))),
      Effect.as(Message.CompletedSelectEngine()),
    ),
});

export const CopyKey = Command.define("CopyApiKey", {
  args: { key: Schema.String },
  messages: [Message.CopiedKey, Message.FailedCopyKey],
  execute: ({ key }) =>
    Effect.tryPromise(() => writeClipboardText(key)).pipe(
      Effect.map(() => { toast("API key copied"); return Message.CopiedKey(); }),
      Effect.catch(() => Effect.sync(() => { toast("Couldn't access the clipboard"); return Message.FailedCopyKey(); })),
    ),
});

/** "Copied" shows this long. */
export const ResetCopiedLater = Command.define("ResetCopiedLater", {
  messages: [Message.ResetCopied],
  execute: Effect.sleep("1800 millis").pipe(Effect.as(Message.ResetCopied())),
});

/** The server checks the key with the provider before it keeps it. */
export const SaveKey = Command.define("SaveProviderKey", {
  args: { provider: Provider, key: Schema.String },
  messages: [Message.SavedKey, Message.FailedSaveKey],
  execute: ({ provider, key }) =>
    Effect.tryPromise({ try: () => STORES[provider].getState().save(key), catch: (error) => (error instanceof Error ? error.message : "Couldn't save the key.") }).pipe(
      Effect.map(() => { toast(`${PROVIDER_NAMES[provider]} key saved`); return Message.SavedKey({ provider }); }),
      Effect.catch((error) => Effect.succeed(Message.FailedSaveKey({ provider, error }))),
    ),
});

export const RemoveKey = Command.define("RemoveProviderKey", {
  args: { provider: Provider },
  messages: [Message.RemovedKey, Message.FailedRemoveKey],
  execute: ({ provider }) =>
    Effect.tryPromise(() => STORES[provider].getState().remove()).pipe(
      Effect.map(() => { toast(`${PROVIDER_NAMES[provider]} key removed`); return Message.RemovedKey({ provider }); }),
      Effect.catch((error) => Effect.sync(() => { toast(error.cause instanceof Error ? error.cause.message : "Couldn't remove the key."); return Message.FailedRemoveKey({ provider }); })),
    ),
});

/** Whether this server holds each key; a server without the route keeps that section hidden. */
export const LoadKeys = Command.define("LoadProviderKeys", {
  messages: [Message.CompletedLoadKeys],
  execute: Effect.promise(() => Promise.all([useLlm.getState().load(), useJev.getState().load(), useGemini.getState().load()])).pipe(Effect.as(Message.CompletedLoadKeys())),
});

export const Toast = Command.define("SettingsToast", {
  args: { message: Schema.String },
  messages: [Message.CompletedToast],
  execute: ({ message }) => Effect.sync(() => { toast(message); return Message.CompletedToast(); }),
});

/**
 * The docs link back to /settings#how-it-works: bring that list into view. The sections above it
 * grow as they load, so it stays in view until they settle or the reader scrolls.
 */
/** How many frames to wait for the docs list to appear. */
const DOCS_WAIT_FRAMES = 60;

export const ShowDocs = Command.define("ShowDocs", {
  messages: [Message.CompletedShowDocs],
  execute: Effect.callback<ReturnType<typeof Message.CompletedShowDocs>>((resume) => {
    if (window.location.hash !== `#${DOCS_SECTION}`) { resume(Effect.succeed(Message.CompletedShowDocs())); return; }
    let stopWatching = () => {};
    let frame = 0;
    let frames = 0;
    // The list appears once the page has its settings, a frame or two after it opens; give it up to a second.
    const look = () => {
      if (document.getElementById(DOCS_SECTION) || ++frames > DOCS_WAIT_FRAMES) stopWatching = watch(resume);
      else frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    return Effect.sync(() => { cancelAnimationFrame(frame); stopWatching(); });
  }),
});

/** Keep the docs list in view while the page above it settles; returns how to stop early. */
function watch(resume: (effect: Effect.Effect<ReturnType<typeof Message.CompletedShowDocs>>) => void): () => void {
  const target = window.location.hash === `#${DOCS_SECTION}` ? document.getElementById(DOCS_SECTION) : null;
  const content = target?.parentElement;
  if (!target || !content) { resume(Effect.succeed(Message.CompletedShowDocs())); return () => {}; }
  const show = () => target.scrollIntoView({ block: "start" });
  const sizes = new ResizeObserver(show);
  const gestures = ["pointerdown", "wheel", "keydown"] as const;
  const stop = () => {
    sizes.disconnect();
    clearTimeout(settled);
    for (const g of gestures) window.removeEventListener(g, stop);
    resume(Effect.succeed(Message.CompletedShowDocs()));
  };
  sizes.observe(content);
  const settled = setTimeout(stop, 3000);
  for (const g of gestures) window.addEventListener(g, stop, { once: true, passive: true });
  return () => { sizes.disconnect(); clearTimeout(settled); for (const g of gestures) window.removeEventListener(g, stop); };
}
