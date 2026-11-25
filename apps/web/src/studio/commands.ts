/**
 * COMMANDS for the Studio frame. Each ends in a Message, including when it fails.
 */
import { Effect, Schema } from "effect";
import { Command } from "foldkit";
import { STUDIO_TIMEOUT, studioJson } from "../lib/studio";
import { Message, type Check } from "./model";

interface Answers {
  models: { models_ready: boolean };
  asr: { ready: boolean };
  engines: { tts: { active: string; backends: ReadonlyArray<{ id: string; supports_cloning?: boolean }> } };
}

/** What VoiceStudio's three answers say it is ready for. Pure, so it is tested on its own. */
export function checksFrom({ models, asr, engines }: Answers): ReadonlyArray<Check> {
  const cloning = !!engines.tts.backends.find((engine) => engine.id === engines.tts.active)?.supports_cloning;
  return [
    { label: "Voice model", value: models.models_ready ? "installed" : "download required", ok: models.models_ready },
    { label: "Transcription", value: asr.ready ? "ready" : "model required", ok: asr.ready },
    { label: "Cloning engine", value: cloning ? "selected" : "select a cloning engine in VoiceStudio", ok: cloning },
  ];
}

/** Ask VoiceStudio about its voice model, its transcription model and its engine, all at once. Stopping it aborts the requests. */
export const CheckReadiness = Command.define("CheckReadiness", {
  args: { asked: Schema.Number },
  messages: [Message.SucceededCheckReadiness, Message.FailedCheckReadiness],
  execute: ({ asked }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const read = { signal, timeoutMs: STUDIO_TIMEOUT.read };
        const [models, asr, engines] = await Promise.all([
          studioJson<Answers["models"]>("/setup/status", read),
          studioJson<Answers["asr"]>("/dictation/readiness?purpose=transcribe", read),
          studioJson<Answers["engines"]>("/engines", read),
        ]);
        return checksFrom({ models, asr, engines });
      },
      catch: (error) => (error instanceof Error && error.message ? error.message : "VoiceStudio is unavailable."),
    }).pipe(
      Effect.map((checks) => Message.SucceededCheckReadiness({ asked, checks })),
      Effect.catch((error) => Effect.succeed(Message.FailedCheckReadiness({ asked, error }))),
    ),
});
