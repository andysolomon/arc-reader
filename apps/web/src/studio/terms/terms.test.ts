/**
 * Browser-free tests for Studio's model terms: reading VoiceStudio's disclosure, accepting one
 * model at a time, and the notice through Scene.
 */
import { Option } from "effect";
import { Scene } from "foldkit";
import { describe, expect, test } from "vitest";
import { AcceptTerms, termsFrom } from "./commands";
import { Message, type Model } from "./model";
import { init, update } from "./update";
import { view as notice } from "./view";

/** The notice draws nothing when there is nothing to accept; Scene needs an element, so this wraps it. */
const view = (model: Model, h: Parameters<typeof notice>[1]) => h.div([], [notice(model, h) ?? ""]);

const OMNI = termsFrom({
  repo_id: "k2-fsa/OmniVoice",
  info: { license: "Noncommercial", notes: "Review required", evidence_url: "https://huggingface.co/k2-fsa/OmniVoice" },
  acceptance: { accepted: false, fingerprint: "v2:reviewed", category: "noncommercial" },
});
const TOKENIZER = termsFrom({ repo_id: "eustlb/higgs-audio-v2-tokenizer", info: {}, acceptance: { accepted: true } });
const loaded = (open = true): Model => ({ ...init().model, open, loading: { _tag: "Loaded", models: [OMNI, TOKENIZER] } });

describe("update", () => {
  test("a disclosure with details missing reads as empty", () => {
    expect(TOKENIZER).toEqual({ repo: "eustlb/higgs-audio-v2-tokenizer", license: "", notes: "", evidenceUrl: "", accepted: true, fingerprint: "", category: "" });
    expect(init().commands?.map((command) => command.name)).toEqual(["LoadTerms"]);
  });

  test("a model is accepted only once its box is ticked, one at a time, for the terms that were shown", () => {
    expect(update(loaded(), Message.ClickedAccept({ repo: OMNI.repo })).commands ?? []).toEqual([]);
    const ticked = update(loaded(), Message.ToggledReviewed({ repo: OMNI.repo, checked: true })).model;
    const accepting = update(ticked, Message.ClickedAccept({ repo: OMNI.repo }));
    expect(accepting.commands?.map((command) => [command.name, command.args])).toEqual([["AcceptTerms", { repo: OMNI.repo, fingerprint: "v2:reviewed" }]]);
    expect(update(accepting.model, Message.ClickedAccept({ repo: OMNI.repo })).commands ?? []).toEqual([]);
    const accepted = update(accepting.model, Message.SucceededAccept({ repo: OMNI.repo, acceptance: { accepted: true, fingerprint: "v2:reviewed", category: "noncommercial" } })).model;
    expect(accepted.loading._tag === "Loaded" && accepted.loading.models.every((m) => m.accepted)).toBe(true);
    expect(Option.isNone(accepted.accepting)).toBe(true);
  });
});

describe("view", () => {
  test("nothing while loading or once every model is accepted", () => {
    Scene.scene({ update, view }, Scene.given(init().model), Scene.expect(Scene.role("button")).toBeAbsent());
    Scene.scene({ update, view }, Scene.given({ ...loaded(), loading: { _tag: "Loaded", models: [TOKENIZER] } } satisfies Model), Scene.expect(Scene.role("button")).toBeAbsent());
  });

  test("terms that couldn't be checked say so", () => {
    Scene.scene({ update, view }, Scene.given({ ...init().model, loading: { _tag: "Failed", error: "Not found" } } satisfies Model),
      Scene.expect(Scene.text("Could not check voice model terms.")).toExist(),
      Scene.click(Scene.role("button", { name: "Review model terms" })),
      Scene.expect(Scene.role("alert")).toHaveText("Not found"),
    );
  });

  test("reviewing: each pending model with its terms, accepted only after ticking", () => {
    Scene.scene({ update, view }, Scene.given(loaded(false)),
      Scene.expect(Scene.text("Voice generation needs model license acceptance.")).toExist(),
      Scene.click(Scene.role("button", { name: "Review model terms" })),
      Scene.expect(Scene.role("heading", { name: "k2-fsa/OmniVoice" })).toExist(),
      Scene.expect(Scene.role("heading", { name: "eustlb/higgs-audio-v2-tokenizer" })).toBeAbsent(),
      Scene.expect(Scene.role("link", { name: "Read model terms and evidence" })).toHaveAttr("target", "_blank"),
      Scene.expect(Scene.role("button", { name: "Accept terms for this model" })).toBeDisabled(),
      Scene.click(Scene.role("checkbox")),
      Scene.expect(Scene.role("button", { name: "Accept terms for this model" })).toBeEnabled(),
      Scene.click(Scene.role("button", { name: "Accept terms for this model" })),
      Scene.Command.resolve(AcceptTerms, Message.SucceededAccept({ repo: OMNI.repo, acceptance: { accepted: true, fingerprint: "v2:reviewed", category: "noncommercial" } })),
      Scene.expect(Scene.role("button")).toBeAbsent(),
    );
  });
});
