/**
 * COMMANDS for Transcribe and Dictate. Each ends in a Message, including when it fails.
 */
import { Effect, Schema } from "effect";
import { Command, ManagedResource } from "foldkit";
import type { MicHandle } from "@readaloud/practice/mic";
import { downloadText, subtitles, transcribe } from "../../lib/studio";
import { navigate } from "../../shell/history";
import { useLibrary } from "../../state/library";
import { AudioFile, Message, Segment } from "./model";

/** The microphone while Dictate records. Its own name, so it never meets Practice's. */
export const DictationMic = ManagedResource.tag<MicHandle>()("DictationMic");
export type DictationMicService = ManagedResource.ServiceOf<typeof DictationMic>;

const said = (error: unknown, otherwise: string) => (error instanceof Error && error.message ? error.message : otherwise);

/** Turn speech into text on the local VoiceStudio: quick for dictation, careful for a file. Stopping it aborts the upload. */
export const Transcribe = Command.define("Transcribe", {
  args: { asked: Schema.Number, file: AudioFile, dictate: Schema.Boolean },
  messages: [Message.SucceededTranscribe, Message.FailedTranscribe],
  interrupt: true,
  execute: ({ asked, file, dictate }) =>
    Effect.tryPromise({ try: (signal) => transcribe(file, dictate, signal), catch: (error) => said(error, "Something went wrong.") }).pipe(
      Effect.map((transcript) => Message.SucceededTranscribe({
        asked,
        transcript: { text: transcript.text ?? "", ...(transcript.segments ? { segments: transcript.segments.map(({ start, end, text }) => ({ start, end, text })) } : {}) },
      })),
      Effect.catch((error) => Effect.succeed(Message.FailedTranscribe({ asked, error }))),
    ),
});

/** Close the recording into a file. */
export const FinishRecording = Command.define("FinishRecording", {
  args: { take: Schema.Number },
  messages: [Message.RecordedTake, Message.FailedFinishRecording],
  execute: ({ take }) =>
    DictationMic.get.pipe(
      Effect.flatMap((mic) => Effect.promise(() => mic.finish())),
      Effect.map((file) => (file ? Message.RecordedTake({ take, file }) : Message.FailedFinishRecording({ take }))),
      Effect.catch(() => Effect.succeed(Message.FailedFinishRecording({ take }))),
    ),
});

/** Keep the text as a new document, then show the Library. */
export const SaveToLibrary = Command.define("SaveToLibrary", {
  args: { text: Schema.String, title: Schema.String, domain: Schema.String },
  messages: [Message.SucceededSave, Message.FailedSave],
  execute: ({ text, title, domain }) =>
    Effect.tryPromise({
      try: async () => { await useLibrary.getState().create({ text, title, source: "file", domain }); navigate("/library"); },
      catch: (error) => said(error, "Something went wrong."),
    }).pipe(
      Effect.as(Message.SucceededSave()),
      Effect.catch((error) => Effect.succeed(Message.FailedSave({ error }))),
    ),
});

export const DownloadText = Command.define("DownloadText", {
  args: { text: Schema.String },
  messages: [Message.CompletedDownload],
  execute: ({ text }) => Effect.sync(() => { downloadText(text, "transcript.txt"); return Message.CompletedDownload(); }),
});

/** The timed transcript as an .srt file. */
export const DownloadSubtitles = Command.define("DownloadSubtitles", {
  args: { segments: Schema.Array(Segment) },
  messages: [Message.CompletedDownload],
  execute: ({ segments }) => Effect.sync(() => { downloadText(subtitles([...segments]), "transcript.srt", "application/x-subrip"); return Message.CompletedDownload(); }),
});
