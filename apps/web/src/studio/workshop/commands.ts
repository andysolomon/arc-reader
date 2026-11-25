/**
 * COMMANDS for Clone and Design. Each ends in a Message, including when it fails.
 */
import { Effect, Option, Schema } from "effect";
import { Command, ManagedResource } from "foldkit";
import type { MicHandle } from "@readaloud/practice/mic";
import { STUDIO_TIMEOUT, jsonBody, studioJson, type Design as StudioDesign, type Profile } from "../../lib/studio";
import { explainDesign } from "../../lib/voiceDesign";
import { useVoices } from "../../state/voices";
import { AudioFile, Design, Message } from "./model";

/** The microphone while a new voice's sample is recorded. Its own name, so it never meets another tool's. */
export const WorkshopMic = ManagedResource.tag<MicHandle>()("WorkshopMic");
export type WorkshopMicService = ManagedResource.ServiceOf<typeof WorkshopMic>;

const said = (error: unknown) => (error instanceof Error && error.message ? error.message : "Something went wrong.");

export const FinishRecording = Command.define("FinishWorkshopRecording", {
  args: { take: Schema.Number },
  messages: [Message.RecordedTake, Message.FailedFinishRecording],
  execute: ({ take }) =>
    WorkshopMic.get.pipe(
      Effect.flatMap((mic) => Effect.promise(() => mic.finish())),
      Effect.map((file) => (file ? Message.RecordedTake({ take, file }) : Message.FailedFinishRecording({ take }))),
      Effect.catch(() => Effect.succeed(Message.FailedFinishRecording({ take }))),
    ),
});

/** Ask VoiceStudio which of its settings a description sets, and explain what it heard and ignored. */
export const InterpretDescription = Command.define("InterpretDescription", {
  args: { description: Schema.String },
  messages: [Message.SucceededInterpret, Message.FailedInterpret],
  execute: ({ description }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const describe = (text: string) => studioJson<StudioDesign>("/design/describe", { ...jsonBody({ description: text }), signal, timeoutMs: STUDIO_TIMEOUT.read });
        const result = await describe(description);
        const explanation = await explainDesign(description, result, describe);
        return { attrs: result.attrs, instruct: result.instruct, heard: explanation.heard, ignored: explanation.ignored };
      },
      catch: said,
    }).pipe(
      Effect.map((design) => Message.SucceededInterpret({ design })),
      Effect.catch((error) => Effect.succeed(Message.FailedInterpret({ error }))),
    ),
});

/** Save the new voice, then reload the voice list so it can be chosen. */
export const SaveVoice = Command.define("SaveVoice", {
  args: { mode: Schema.Literals(["clone", "design"]), name: Schema.String, reference: Schema.String, file: Schema.Option(AudioFile), design: Schema.Option(Design) },
  messages: [Message.SucceededSave, Message.FailedSave],
  execute: ({ mode, name, reference, file, design }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const body = new FormData();
        body.set("name", name.trim()); body.set("kind", mode); body.set("language", "Auto");
        body.set("ref_text", reference.trim());
        if (mode === "clone" && Option.isSome(file)) body.set("ref_audio", file.value);
        if (mode === "design" && Option.isSome(design)) { body.set("vd_states", JSON.stringify(design.value.attrs)); body.set("instruct", design.value.instruct); body.set("seed", "42"); }
        const profile = await studioJson<Profile>("/profiles", { method: "POST", body, signal, timeoutMs: STUDIO_TIMEOUT.work });
        await useVoices.getState().load();
        return { id: profile.id, name: profile.name };
      },
      catch: said,
    }).pipe(
      Effect.map((saved) => Message.SucceededSave({ saved })),
      Effect.catch((error) => Effect.succeed(Message.FailedSave({ error }))),
    ),
});
