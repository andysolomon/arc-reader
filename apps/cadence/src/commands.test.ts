/**
 * Command tests: each runs a Command's Effect for real, against a stubbed browser (fetch,
 * localStorage). Story and Scene never run a Command's body; these do, and they check that
 * a failure comes back as a Message with words to show, never as a thrown error.
 */
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { configurePractice } from "@readaloud/practice/host";
import { JudgeWord, LoadPassage, LookUpWord, MintReaderId, PROGRESS_KEY, SaveProgress, SpeakWord } from "./commands";
import { flags } from "./testSupport";
import { emptyModel } from "./update";

const run = <A>(command: { effect: Effect.Effect<A, never, never> }) => Effect.runPromise(command.effect);

const storage = () => {
  const kept = new Map<string, string>();
  return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); } };
};

let local: ReturnType<typeof storage>;
beforeEach(() => { local = storage(); vi.stubGlobal("localStorage", local); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("LoadPassage", () => {
  test("a bundled passage at the level asked for, never one of those to avoid", async () => {
    // Above one half, so no news passage is tried; the last of the pool is picked.
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const first = await run(LoadPassage({ band: "6-8", avoid: [], load: 7 }));
    expect(first).toMatchObject({ _tag: "LoadedPassage", load: 7, passage: { band: "6-8", source: "public-domain", title: "Peter Pan" } });
    if (first._tag !== "LoadedPassage") throw new Error("expected a passage");
    const second = await run(LoadPassage({ band: "6-8", avoid: [first.passage.id], load: 8 }));
    expect(second).toMatchObject({ _tag: "LoadedPassage", load: 8 });
    expect(second._tag === "LoadedPassage" && second.passage.id).not.toBe(first.passage.id);
  });

  test("when the news can't be reached, a bundled passage is used instead", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.1);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect(await run(LoadPassage({ band: "9-12", avoid: [], load: 1 }))).toMatchObject({ _tag: "LoadedPassage", passage: { band: "9-12", source: "public-domain" } });
  });
});

describe("SaveProgress", () => {
  const { progress } = emptyModel(flags({ version: 2, state: { band: "college", points: 9, readerId: "a", readerName: "Andrew" } }));

  test("writes the form the React app wrote, so earlier progress and later progress are one", async () => {
    expect(await run(SaveProgress({ progress }))).toEqual({ _tag: "CompletedSaveProgress" });
    const written = JSON.parse(local.kept.get(PROGRESS_KEY) ?? "null");
    expect(written.version).toBe(2);
    expect(written.state).toMatchObject({ band: "college", points: 9, readerId: "a", readerName: "Andrew", others: {}, history: [], words: {} });
    // Reading it back gives the same progress.
    expect(emptyModel(flags(written)).progress).toEqual(progress);
  });

  test("a full store is a Message, not a crash", async () => {
    local.setItem = () => { throw new DOMException("QuotaExceededError"); };
    expect(await run(SaveProgress({ progress }))).toEqual({ _tag: "FailedSaveProgress" });
  });
});

describe("LookUpWord", () => {
  const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { "content-type": "application/json" } });

  test("the model's answer becomes how to say the word and what it means, and is kept on this device", async () => {
    const fetched = vi.fn(async () => reply(JSON.stringify({ respelling: "GAHR-dn", ipa: "/ˈɡɑrdn/", partOfSpeech: "noun", meaning: "A piece of ground where plants are grown.", root: "null" })));
    vi.stubGlobal("fetch", fetched);
    const found = await run(LookUpWord({ id: 3, word: "garden", sentence: "She was playing in a garden." }));
    expect(found).toMatchObject({ _tag: "SucceededLookUpWord", id: 3, info: { respelling: "GAHR-dn", meaning: "A piece of ground where plants are grown.", root: null } });
    await run(LookUpWord({ id: 4, word: "garden", sentence: "She was playing in a garden." }));
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  test("a server error and an unusable answer both come back as words to show", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    expect(await run(LookUpWord({ id: 1, word: "hallow", sentence: undefined }))).toEqual({ _tag: "FailedLookUpWord", id: 1, error: "Couldn't look this word up right now." });
    vi.stubGlobal("fetch", vi.fn(async () => reply("I can't help with that.")));
    expect(await run(LookUpWord({ id: 2, word: "rightful", sentence: undefined }))).toEqual({ _tag: "FailedLookUpWord", id: 2, error: "Couldn't look this word up right now." });
  });
});

describe("the voice and the judge", () => {
  test("a voice that can't make the word says which word", async () => {
    configurePractice({ synthesize: () => ({ lang: "en-US", clip: Promise.reject(new Error("Couldn't make the speech.")) }) });
    expect(await run(SpeakWord({ id: 5, word: "hallow" }))).toEqual({ _tag: "FailedSpeakWord", id: 5, error: 'Couldn\'t say "hallow".' });
  });

  test("a recording this browser can't read is a Message with words to show", async () => {
    const judged = await run(JudgeWord({ id: 6, word: "hallow", recording: new Blob(["not audio"]) }));
    expect(judged).toMatchObject({ _tag: "FailedJudgeWord", id: 6 });
    expect(judged._tag === "FailedJudgeWord" && judged.error).toMatch(/\S/);
  });

  test("a reader's id is new each time", async () => {
    const [a, b] = [await run(MintReaderId()), await run(MintReaderId())];
    expect(a.id).not.toBe(b.id);
  });
});
