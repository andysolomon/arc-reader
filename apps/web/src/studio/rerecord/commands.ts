/**
 * COMMANDS for Re-record. Each ends in a Message, including when it fails.
 */
import { Effect, Schema } from "effect";
import { Command, ManagedResource } from "foldkit";
import type { MicHandle } from "@readaloud/practice/mic";
import { STUDIO_TIMEOUT, idPath, studioJson, type Profile } from "../../lib/studio";
import { useVoices } from "../../state/voices";
import { AudioFile, Message } from "./model";

/** The microphone while a new reference is recorded. Its own name, so it never meets another tool's. */
export const RerecordMic = ManagedResource.tag<MicHandle>()("RerecordMic");
export type RerecordMicService = ManagedResource.ServiceOf<typeof RerecordMic>;

const said = (error: unknown) => (error instanceof Error && error.message ? error.message : "Something went wrong.");
const profileOf = (profile: Profile) => ({ name: profile.name, kind: profile.kind === "design" ? "design" as const : "clone" as const });

export const LoadProfile = Command.define("LoadProfile", {
  args: { id: Schema.String },
  messages: [Message.SucceededLoadProfile, Message.FailedLoadProfile],
  execute: ({ id }) =>
    Effect.tryPromise({ try: (signal) => studioJson<Profile>(`/profiles/${idPath(id)}`, { signal, timeoutMs: STUDIO_TIMEOUT.read }), catch: said }).pipe(
      Effect.map((profile) => Message.SucceededLoadProfile({ profile: profileOf(profile) })),
      Effect.catch((error) => Effect.succeed(Message.FailedLoadProfile({ error }))),
    ),
});

export const FinishRecording = Command.define("FinishRerecording", {
  args: { take: Schema.Number },
  messages: [Message.RecordedTake, Message.FailedFinishRecording],
  execute: ({ take }) =>
    RerecordMic.get.pipe(
      Effect.flatMap((mic) => Effect.promise(() => mic.finish())),
      Effect.map((file) => (file ? Message.RecordedTake({ take, file }) : Message.FailedFinishRecording({ take }))),
      Effect.catch(() => Effect.succeed(Message.FailedFinishRecording({ take }))),
    ),
});

/** Replace the voice's recording, and its name when that changed. The voice list reloads with it. */
export const Rerecord = Command.define("Rerecord", {
  args: { id: Schema.String, file: AudioFile, reference: Schema.String, name: Schema.String },
  messages: [Message.SucceededRerecord, Message.FailedRerecord],
  execute: ({ id, file, reference, name }) =>
    Effect.tryPromise({ try: () => useVoices.getState().rerecord(id, file, reference, name || undefined), catch: said }).pipe(
      Effect.map((profile) => Message.SucceededRerecord({ profile: profileOf(profile) })),
      Effect.catch((error) => Effect.succeed(Message.FailedRerecord({ error }))),
    ),
});
