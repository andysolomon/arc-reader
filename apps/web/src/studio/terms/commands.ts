/**
 * COMMANDS for Studio's model terms. Each ends in a Message, including when it fails.
 */
import { Effect, Schema } from "effect";
import { Command } from "foldkit";
import { STUDIO_TIMEOUT, jsonBody, studioJson } from "../../lib/studio";
import { Message, type Acceptance, type Terms } from "./model";

/** The models whose terms Studio asks about. */
export const MODELS = ["k2-fsa/OmniVoice", "eustlb/higgs-audio-v2-tokenizer"];

interface Disclosure {
  repo_id: string;
  info?: { license?: string; notes?: string; evidence_url?: string };
  acceptance?: { accepted?: boolean; fingerprint?: string; category?: string };
}

const acceptanceFrom = (answer: Disclosure["acceptance"]): Acceptance =>
  ({ accepted: !!answer?.accepted, fingerprint: answer?.fingerprint ?? "", category: answer?.category ?? "" });

/** VoiceStudio's disclosure as the screen keeps it. Pure, so it is tested on its own. */
export const termsFrom = (answer: Disclosure): Terms => ({
  repo: answer.repo_id,
  license: answer.info?.license ?? "",
  notes: answer.info?.notes ?? "",
  evidenceUrl: answer.info?.evidence_url ?? "",
  ...acceptanceFrom(answer.acceptance),
});

const said = (error: unknown) => (error instanceof Error && error.message ? error.message : "Something went wrong.");

export const LoadTerms = Command.define("LoadTerms", {
  messages: [Message.SucceededLoadTerms, Message.FailedLoadTerms],
  execute: Effect.tryPromise({
    try: (signal) => Promise.all(MODELS.map((repo) => studioJson<Disclosure>(`/models/licenses/details/${repo}`, { signal, timeoutMs: STUDIO_TIMEOUT.read }))),
    catch: said,
  }).pipe(
    Effect.map((answers) => Message.SucceededLoadTerms({ models: answers.map(termsFrom) })),
    Effect.catch((error) => Effect.succeed(Message.FailedLoadTerms({ error }))),
  ),
});

/** Accept one model's terms, for the version of them that was shown. */
export const AcceptTerms = Command.define("AcceptTerms", {
  args: { repo: Schema.String, fingerprint: Schema.String },
  messages: [Message.SucceededAccept, Message.FailedAccept],
  execute: ({ repo, fingerprint }) =>
    Effect.tryPromise({
      try: (signal) => studioJson<Disclosure["acceptance"]>("/models/licenses/accept", { ...jsonBody({ repo_id: repo, fingerprint, accepted: true }), signal, timeoutMs: STUDIO_TIMEOUT.read }),
      catch: said,
    }).pipe(
      Effect.map((answer) => Message.SucceededAccept({ repo, acceptance: acceptanceFrom(answer) })),
      Effect.catch((error) => Effect.succeed(Message.FailedAccept({ error }))),
    ),
});
