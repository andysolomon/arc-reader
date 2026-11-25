/**
 * MODEL and MESSAGES for Settings → API usage & spending: the speech this browser generated, by
 * month and provider, from the usage ledger (lib/usage.ts). A child program of the Settings page.
 * Schemas only.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";

export const UsageProvider = Schema.Literals(["openai", "fish", "phonon", "voicestudio", "unknown"]);
export type UsageProvider = typeof UsageProvider.Type;

/** One day's speech from one provider and model, as the ledger keeps it. */
export const Row = Schema.Struct({
  day: Schema.String,
  provider: UsageProvider,
  model: Schema.String,
  requests: Schema.Number,
  characters: Schema.Number,
  bytes: Schema.Number,
  audioSeconds: Schema.Number,
  inputTokens: Schema.NullOr(Schema.Number),
  outputTokens: Schema.NullOr(Schema.Number),
  costUsd: Schema.NullOr(Schema.Number),
  pricing: Schema.String,
  legacy: Schema.Boolean,
});
export type Row = typeof Row.Type;

/** Which providers have a key or server set up now. */
export const Configured = Schema.Struct({ openai: Schema.Boolean, fish: Schema.Boolean, voicestudio: Schema.Boolean, phonon: Schema.Boolean });
export type Configured = typeof Configured.Type;

export const Ledger = Schema.Struct({
  rows: Schema.Array(Row),
  /** Saving or reading the ledger failed at some point, so totals may be short. */
  storageError: Schema.Boolean,
  /** This month, as `YYYY-MM`. */
  currentMonth: Schema.String,
  configured: Configured,
});
export type Ledger = typeof Ledger.Type;

export const Model = Schema.Struct({
  /** The ledger, from the moment the section opens (its Subscription reads it at once). */
  ledger: Schema.Option(Ledger),
  /** A month other than this one, when one is picked. */
  month: Schema.Option(Schema.String),
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  // The user
  ChoseMonth: { month: Schema.String },

  // Subscriptions
  ChangedLedger: { ledger: Ledger },
});
export type Message = typeof Message.Type;
