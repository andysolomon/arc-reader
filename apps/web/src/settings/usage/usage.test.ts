/**
 * Browser-free tests for Settings → API usage & spending: the month shown, the totals, and the
 * provider rows, through Scene.
 */
import { Option, Schema } from "effect";
import { Scene } from "foldkit";
import { describe, expect, test } from "vitest";
import { Message, type Ledger, type Row } from "./model";
import { init, update } from "./update";
import { view } from "./view";

const row = (day: string, partial: Partial<Row> = {}): Row => ({
  day, provider: "openai", model: "gpt-4o-mini-tts", requests: 4, characters: 1200, bytes: 1200, audioSeconds: 60,
  inputTokens: 300, outputTokens: 2000, costUsd: 0.03, pricing: "$0.60/M input + $12/M audio output", legacy: false, ...partial,
});
const LEDGER: Ledger = {
  rows: [row("2026-11-03"), row("2026-11-20", { provider: "fish", model: "s1", costUsd: 0.01, inputTokens: null, outputTokens: null, pricing: "$15/M UTF-8 bytes" }), row("2026-10-12")],
  storageError: false,
  currentMonth: "2026-11",
  configured: { openai: true, fish: false, voicestudio: true, phonon: false },
};
const shown = (ledger: Ledger = LEDGER) => update(init(), Message.ChangedLedger({ ledger })).model;

describe("update", () => {
  test("a month is picked, and picking this month again follows the calendar", () => {
    const october = update(shown(), Message.ChoseMonth({ month: "2026-10" })).model;
    expect(october.month).toEqual(Option.some("2026-10"));
    expect(update(october, Message.ChoseMonth({ month: "2026-11" })).model.month).toEqual(Option.none());
  });

  test("the ledger fits its schema", () => {
    expect(Schema.is(Message)(Message.ChangedLedger({ ledger: LEDGER }))).toBe(true);
  });
});

describe("view", () => {
  test("this month's totals, the providers, and another month", () => {
    Scene.scene({ update, view }, Scene.given(shown()),
      Scene.expect(Scene.role("region", { name: "API usage and spending" })).toExist(),
      Scene.expect(Scene.text("$0.04")).toExist(),
      Scene.expect(Scene.text("8")).toExist(),
      Scene.expect(Scene.role("img", { name: /^Daily estimated spend for November 2026\./ })).toExist(),
      Scene.expect(Scene.text("Historical usage")).toExist(),
      Scene.expect(Scene.text("1,200 UTF-8 bytes")).toExist(),
      Scene.expect(Scene.role("link", { name: "OpenAI usage dashboard" })).toHaveAttr("href", "https://platform.openai.com/usage"),
      Scene.expect(Scene.text("Earlier usage")).toBeAbsent(),
      Scene.change(Scene.label("Usage month"), "2026-10"),
      Scene.expect(Scene.text("4")).toExist(),
    );
  });

  test("an empty month says how tracking starts", () => {
    Scene.scene({ update, view }, Scene.given(shown({ ...LEDGER, rows: [] })),
      Scene.expect(Scene.text("No speech usage recorded for this month. Generate speech with an API voice to start tracking. Cached playback and browser voices add no API usage.")).toExist(),
      Scene.expect(Scene.role("img")).toBeAbsent(),
    );
  });
});
