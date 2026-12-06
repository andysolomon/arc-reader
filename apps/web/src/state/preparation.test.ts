import { visualBlock, visualKey } from "../lib/visuals";
// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JAMAICAN_PATOIS_VOICE_ID, FISH_PRESET_VOICES, OPENAI_VOICES, PRESET_VOICES } from "../data/voices";
import { cacheKey, prepareInBackground, savePreparedBatch, synthesize } from "../engine/providers";
import { prioritizePreparation } from "../engine/preparation";
import { audioCache, db, docs, type DocRecord } from "../lib/db";
import { codeKey } from "../lib/codeBlocks";
import { preparePatois } from "../lib/patois";
import { isPreparing, PREPARATION_QUEUE_LIMIT, READY_LINGER_MS, SAVE_CONCURRENCY, usePreparation, type PreparationJob } from "./preparation";

vi.hoisted(() => {
  const storage = new Map<string, string>();
  const local = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  };
  Object.defineProperty(window, "localStorage", { value: local, configurable: true });
  vi.stubGlobal("localStorage", local);
});

vi.mock("../engine/providers", async (original) => ({ ...await original<typeof import("../engine/providers")>(), synthesize: vi.fn(), savePreparedBatch: vi.fn(async () => null), prepareInBackground: vi.fn() }));
vi.mock("../engine/preparation", async (original) => ({ ...await original<typeof import("../engine/preparation")>(), prioritizePreparation: vi.fn() }));
vi.mock("../lib/patois", async (original) => ({ ...await original<typeof import("../lib/patois")>(), preparePatois: vi.fn() }));
const [bella, jasper] = PRESET_VOICES;
const record = (id: string): DocRecord => ({ id, title: id, text: `First ${id}.\n\nSecond ${id}.`, voice: null, chars: 20, source: "paste", domain: "Text", createdAt: 0, updatedAt: 0 });
/** Where a passage of `record(id)` is saved on this device. */
const keyOf = (text: string, voice = bella) => cacheKey({ text, voice: voice.id, engine: voice.engine, openaiModel: "tts-1" });
const savedOf = (ids: string[], voices = [bella]) => ids.flatMap((id) => voices.flatMap((voice) => [`First ${id}.`, `Second ${id}.`].map((text) => keyOf(text, voice)))).sort();
const saved = async () => (await audioCache.keys()).sort();
const settled = async () => vi.waitFor(() => expect(usePreparation.getState().jobs.some(isPreparing)).toBe(false), { timeout: 5000 });
function holdBackgroundJobs() {
  const pending: { signal: AbortSignal; release: () => void; activate: (worker: string) => void }[] = [];
  vi.mocked(prepareInBackground).mockImplementation((requests, _start, progress, signal) => new Promise<void>((resolve) => {
    const release = () => { signal!.removeEventListener("abort", release); resolve(); };
    const status = { id: String(pending.length), state: "running" as const, done: 0, total: requests.length };
    progress?.(0, requests.length, { ...status, queued: true });
    pending.push({ signal: signal!, release, activate: (worker) => progress?.(0, requests.length, { ...status, queued: false, worker }) });
    if (signal!.aborted) release();
    else signal!.addEventListener("abort", release, { once: true });
  }));
  return pending;
}

beforeEach(async () => {
  vi.resetAllMocks();
  localStorage.clear();
  usePreparation.setState({ jobs: [] });
  const database = await db();
  await Promise.all([database.clear("docs"), database.clear("audio")]);
  await Promise.all([docs.put(record("a")), docs.put(record("b"))]);
  // Stands in for the speech server: the clip it returns is saved, with word timings when asked for.
  vi.mocked(synthesize).mockImplementation(async (req) => {
    const audio = new Blob(["audio"]);
    await audioCache.put({ key: cacheKey(req), blob: audio, mime: "audio/mpeg", duration: 1, createdAt: 0, ...(req.wordTimings ? { words: [{ start: 0, end: 1 }] } : {}) });
    return { source: "api", audio, duration: 1 };
  });
});
afterEach(async () => { usePreparation.getState().cancelAll(); await settled(); });

describe("Library preparation queue", () => {
  it("prepares spoken code summaries and never submits original source to speech", async () => {
    const source = "const answer = 42;";
    const explanation = "This example assigns a fixed number.";
    const rec = { ...record("a"), text: "Before.\n\n```js\n" + source + "\n```\n\nAfter.", codeSummaries: { [codeKey({ text: source, language: "js" })]: explanation } };
    await docs.put(rec);
    usePreparation.getState().enqueue([rec], [bella]);
    await settled();
    expect(usePreparation.getState().jobs[0].status).toBe("ready");
    expect(vi.mocked(prepareInBackground).mock.calls[0][0].map((r) => r.text)).toEqual(["Before.", explanation, "After."]);
    expect(vi.mocked(synthesize).mock.calls.map(([r]) => r.text)).toEqual(["Before.", explanation, "After."]);
  });

  it("prepares image descriptions instead of visual metadata", async () => {
    const visual = { kind: "image" as const, src: "https://example.com/photo.png", alt: "A bird", caption: "" };
    const explanation = "A bird rests on a branch.";
    const rec = { ...record("a"), text: "Before.\n\n" + visualBlock(visual) + "\n\nAfter.", visualDescriptions: { [visualKey(visual)]: explanation } };
    await docs.put(rec);
    usePreparation.getState().enqueue([rec], [bella]);
    await settled();
    expect(usePreparation.getState().jobs[0].status).toBe("ready");
    expect(vi.mocked(prepareInBackground).mock.calls[0][0].map((r) => r.text)).toEqual(["Before.", explanation, "After."]);
    expect(vi.mocked(synthesize).mock.calls.map(([r]) => r.text)).toEqual(["Before.", explanation, "After."]);
  });

  it("restores interrupted and queued readings automatically, keeping finished jobs and saved progress", async () => {
    const job = (docId: string, status: PreparationJob["status"]): PreparationJob => ({
      id: docId, docId, title: docId, voice: bella, openaiModel: "tts-1", wordTimings: true,
      status, done: 1, total: 2, message: "Old preparation message",
    });
    localStorage.setItem("readaloud:preparation-queue", JSON.stringify({ state: { jobs: [
      job("a", "preparing"), job("b", "queued"), job("ready", "ready"), job("cancelled", "cancelled"), job("error", "error"),
    ] }, version: 0 }));
    await usePreparation.persist.rehydrate();
    await settled();
    expect(usePreparation.getState().jobs.map((j) => [j.docId, j.status, j.done])).toEqual([
      ["a", "ready", 2], ["b", "ready", 2], ["ready", "ready", 1], ["cancelled", "cancelled", 1], ["error", "error", 1],
    ]);
    // Both restored readings are saved whole, with the model and word timings they were queued with.
    expect(await saved()).toEqual(savedOf(["a", "b"]));
    expect((await audioCache.get(keyOf("First a.")))?.words).toBeDefined();
    const persisted = JSON.parse(localStorage.getItem("readaloud:preparation-queue")!).state.jobs;
    expect(persisted[0]).toMatchObject({ status: "ready", done: 2 });
    expect(persisted[0].message).toBeUndefined();
  });

  it("clears a finished reading from the queue after a moment, and drops finished readings on restart", async () => {
    usePreparation.getState().enqueue([record("a")], [bella]);
    await settled();
    expect(usePreparation.getState().jobs.map((j) => j.status)).toEqual(["ready"]);
    await vi.waitFor(() => expect(usePreparation.getState().jobs).toEqual([]), { timeout: READY_LINGER_MS + 2000 });

    const ready: PreparationJob = { id: "done", docId: "a", title: "a", voice: bella, openaiModel: "tts-1", wordTimings: true, status: "ready", done: 2, total: 2 };
    localStorage.setItem("readaloud:preparation-queue", JSON.stringify({ state: { jobs: [ready, { ...ready, id: "failed", status: "error", message: "Server refused" }] }, version: 0 }));
    await usePreparation.persist.rehydrate();
    expect(usePreparation.getState().jobs.map((j) => j.id)).toEqual(["failed"]);
  }, READY_LINGER_MS + 10_000);

  it("resumes saving after a lost connection, reusing saved passages and never sending the reading again", async () => {
    const generate = vi.mocked(synthesize).getMockImplementation()!;
    let disconnected = false;
    const generated: string[] = [];
    vi.mocked(synthesize).mockImplementation(async (req) => {
      if (req.text === "Second a." && !disconnected) {
        disconnected = true;
        throw new TypeError("Server restarted");
      }
      const cached = await audioCache.get(cacheKey(req));
      if (cached) return { source: "cache", audio: cached.blob, duration: cached.duration };
      generated.push(req.text);
      return generate(req);
    });
    usePreparation.getState().enqueue([record("a")], [bella]);
    // The server has made it, so the reading stays saving while only the download is retried.
    await vi.waitFor(() => expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "saving", done: 1, message: "Waiting to save on this device" }));
    await settled();
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "ready", done: 2 });
    expect(generated).toEqual(["First a.", "Second a."]);
    // The server was asked for the reading once.
    expect(prepareInBackground).toHaveBeenCalledTimes(1);
  });

  it("resumes at the first uncommitted batch after a disconnect", async () => {
    const rec = { ...record("batch"), text: Array.from({ length: 64 }, (_, i) => `Passage ${i}.`).join("\n\n") };
    await docs.put(rec);
    vi.mocked(prepareInBackground).mockImplementation(async (requests, _start, progress) => {
      progress?.(requests.length, requests.length, { id: "server-reading", state: "done", done: requests.length, total: requests.length });
    });
    const attempted: number[][] = [];
    vi.mocked(savePreparedBatch).mockImplementation(async (_id, group) => {
      attempted.push(group.map(p => p.index));
      if (attempted.length === 2) throw new TypeError("Disconnected");
      // A byte-limited response can return fewer passages than requested.
      const accepted = group.slice(0, 20);
      const records = accepted.map(({ request }) => ({
        key: cacheKey(request), blob: new Blob(["clip"]), duration: 1, mime: "audio/mpeg", createdAt: 0,
      }));
      await audioCache.putMany(records);
      return { count: records.length, saved: new Set(records.map(r => r.key)) };
    });
    usePreparation.getState().enqueue([rec], [bella]);
    await settled();
    expect(attempted.map(indices => indices[0])).toEqual([0, 20, 20, 40, 60]);
    expect(attempted[0]).toHaveLength(32);
    expect(await saved()).toHaveLength(64);
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "ready", done: 64 });
    expect(prepareInBackground).toHaveBeenCalledTimes(1);
    expect(synthesize).not.toHaveBeenCalled();
  });

  it("finishes a reading already saved on this device without asking for any passage again", async () => {
    for (const text of ["First a.", "Second a."]) {
      await audioCache.put({ key: keyOf(text), blob: new Blob(["audio"]), mime: "audio/mpeg", duration: 1, createdAt: 0 });
    }
    usePreparation.getState().enqueue([record("a")], [bella]);
    await settled();
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "ready", done: 2, total: 2 });
    expect(synthesize).not.toHaveBeenCalled();
  });

  it("goes back to saving after a reload, only for the passages not saved yet", async () => {
    await audioCache.put({ key: cacheKey({ text: "First a.", voice: bella.id, engine: bella.engine, openaiModel: "tts-1" }), blob: new Blob(["audio"]), mime: "audio/mpeg", duration: 1, createdAt: 0 });
    const saving: PreparationJob = { id: "a", docId: "a", title: "a", voice: bella, openaiModel: "tts-1", wordTimings: true, status: "saving", done: 2, total: 2, step: { done: 1, total: 2 }, serverId: "s1" };
    localStorage.setItem("readaloud:preparation-queue", JSON.stringify({ state: { jobs: [saving] }, version: 0 }));
    await usePreparation.persist.rehydrate();
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "saving", message: "Waiting to save on this device" });
    await settled();
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "ready", done: 2 });
    expect(prepareInBackground).not.toHaveBeenCalled();
    expect(vi.mocked(synthesize).mock.calls.map(([r]) => r.text)).toEqual(["Second a."]);
  });

  it("reconnects an older saving entry without a server ID before downloading its missing passages", async () => {
    const kept = keyOf("First a.");
    await audioCache.put({ key: kept, blob: new Blob(["already here"]), duration: 1, mime: "audio/mpeg", createdAt: 0 });
    const job: PreparationJob = { id: "legacy", docId: "a", title: "a", voice: bella, openaiModel: "tts-1", wordTimings: false, status: "saving", done: 2, total: 2 };
    vi.mocked(prepareInBackground).mockImplementationOnce(async (_requests, _start, report) => {
      report?.(2, 2, { id: "replacement", state: "done", done: 2, total: 2 });
    });
    localStorage.setItem("readaloud:preparation-queue", JSON.stringify({ state: { jobs: [job] }, version: 0 }));
    await usePreparation.persist.rehydrate();
    await settled();
    expect(prepareInBackground).toHaveBeenCalledTimes(1);
    expect(savePreparedBatch).toHaveBeenCalledWith("replacement", [expect.objectContaining({ index: 1 })], expect.anything());
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "ready", serverId: "replacement" });
    expect((await audioCache.get(kept))?.createdAt).toBe(0);
  });

  it("cancels a reading waiting to retry its save and advances the queue", async () => {
    vi.mocked(synthesize).mockRejectedValueOnce(new TypeError("Server restarted"));
    usePreparation.getState().enqueue([record("a"), record("b")], [bella]);
    await vi.waitFor(() => {
      expect(vi.mocked(synthesize).mock.calls.some(([req]) => req.docId === "a")).toBe(true);
      expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "saving", message: "Waiting to save on this device" });
    });
    usePreparation.getState().cancel(usePreparation.getState().jobs[0].id);
    await settled();
    expect(usePreparation.getState().jobs.map((j) => j.status)).toEqual(["cancelled", "ready"]);
    // Nothing of the cancelled reading is saved; the next one is saved whole.
    expect(await saved()).toEqual(savedOf(["b"]));
  });

  it("says a reading is being sent until the server accepts it, then that the server can't be reached", async () => {
    let report!: (status: { submitting?: boolean; unreachable?: boolean; queued?: boolean }) => void;
    vi.mocked(prepareInBackground).mockImplementation((requests, _start, progress, signal) => new Promise<void>((resolve) => {
      report = (flags) => progress?.(0, requests.length, { id: "", state: "running", done: 0, total: requests.length, ...flags });
      signal!.addEventListener("abort", () => resolve(), { once: true });
    }));
    usePreparation.getState().enqueue([record("a")], [bella]);
    // Before the server has answered at all, nothing is waiting for a machine.
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "queued", message: "Sending to the server…" });
    await vi.waitFor(() => expect(report).toBeDefined());
    report({ submitting: true });
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "queued", message: "Sending to the server…" });
    report({ unreachable: true });
    expect(usePreparation.getState().jobs[0].message).toBe("Can't reach the server. Retrying…");
    report({ queued: true });
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "queued", message: undefined });
  });

  it("counts passages saved on this device after the server makes them, and drops the count when the step ends", async () => {
    const steps: unknown[] = [];
    const stop = usePreparation.subscribe((state) => { const job = state.jobs[0]; if (job?.status === "saving") steps.push(job.step); });
    usePreparation.getState().enqueue([record("a")], [bella]);
    await settled();
    stop();
    // It waits for a place to save before it counts anything.
    expect(steps.at(0)).toBeUndefined();
    expect(steps.find(Boolean)).toEqual({ done: 0, total: 2 });
    expect(steps.at(-1)).toEqual({ done: 2, total: 2 });
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "ready", done: 2, total: 2 });
  });

  it("sends more readings to the server while this device saves the ones it made, a few at a time", async () => {
    const records = Array.from({ length: PREPARATION_QUEUE_LIMIT + 2 }, (_, i) => record(`doc${i}`));
    await Promise.all(records.map((rec) => docs.put(rec)));
    const pending = holdBackgroundJobs();
    const downloads: (() => void)[] = [];
    vi.mocked(synthesize).mockImplementation((req) => new Promise((resolve, reject) => {
      req.signal?.addEventListener("abort", () => reject(req.signal!.reason), { once: true });
      downloads.push(async () => {
        const audio = new Blob(["audio"]);
        await audioCache.put({ key: cacheKey(req), blob: audio, mime: "audio/mpeg", duration: 1, createdAt: 0 });
        resolve({ source: "api", audio, duration: 1 });
      });
    }));
    usePreparation.getState().enqueue(records, [bella]);
    await vi.waitFor(() => expect(pending).toHaveLength(PREPARATION_QUEUE_LIMIT));
    // The server makes every reading it has; their saves stall, as on a phone that went to sleep.
    pending.forEach((job) => job.release());
    await vi.waitFor(() => expect(pending).toHaveLength(PREPARATION_QUEUE_LIMIT + 2));
    const saving = () => usePreparation.getState().jobs.filter((job) => job.status === "saving");
    await vi.waitFor(() => expect(saving()).toHaveLength(PREPARATION_QUEUE_LIMIT));
    expect(saving().filter((job) => job.step)).toHaveLength(SAVE_CONCURRENCY);
    expect(downloads).toHaveLength(SAVE_CONCURRENCY);
    expect(saving().filter((job) => !job.step).every((job) => job.message === "Waiting to save on this device")).toBe(true);
    // Finishing one reading's passages hands its place to the next reading waiting to save.
    await downloads[0]();
    await vi.waitFor(() => expect(downloads).toHaveLength(SAVE_CONCURRENCY + 1));
    await downloads[SAVE_CONCURRENCY]();
    await vi.waitFor(() => expect(usePreparation.getState().jobs.filter((job) => job.status === "ready")).toHaveLength(1));
    expect(downloads).toHaveLength(SAVE_CONCURRENCY + 2);
  });

  it("submits local readings to the machine queue and reports the actual assignment", async () => {
    const pending = holdBackgroundJobs();
    usePreparation.getState().enqueue([record("a"), record("b")], [bella, jasper]);
    await vi.waitFor(() => expect(pending).toHaveLength(4));
    expect(usePreparation.getState().jobs.every((job) => job.status === "queued")).toBe(true);
    expect(usePreparation.getState().enqueue([record("a")], [bella])).toBe(0);
    pending[0].activate("Mac");
    pending[1].activate("Omarchy");
    expect(usePreparation.getState().jobs.map((job) => [job.status, job.worker])).toEqual([
      ["preparing", "Mac"], ["preparing", "Omarchy"], ["queued", undefined], ["queued", undefined],
    ]);
    pending[0].release();
    await vi.waitFor(() => expect(usePreparation.getState().jobs[0].status).toBe("ready"));
    // A drain triggered by completed work must not submit queued server jobs again.
    expect(pending).toHaveLength(4);
    pending.forEach((job) => job.release());
    await settled();
    expect(usePreparation.getState().jobs.every((job) => job.status === "ready")).toBe(true);
  });

  it("moves a waiting server reading to the front, or starts it now, through the server", async () => {
    const pending = holdBackgroundJobs();
    usePreparation.getState().enqueue([record("a"), record("b")], [bella]);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[0].activate("Mac");
    vi.mocked(prioritizePreparation).mockResolvedValue({ id: "1", state: "running", done: 0, total: 2, queued: true, ahead: 0, prioritized: true, busy: true });
    const [running, waiting] = usePreparation.getState().jobs;
    await usePreparation.getState().prioritize(waiting.id, true);
    expect(prioritizePreparation).toHaveBeenCalledWith("1", true);
    expect(usePreparation.getState().jobs[1]).toMatchObject({ status: "queued", ahead: 0, prioritized: true, busy: true });
    // A reading already being prepared has nothing to move ahead of.
    await usePreparation.getState().prioritize(running.id);
    expect(prioritizePreparation).toHaveBeenCalledTimes(1);
    pending.forEach((job) => job.release());
    await settled();
  });

  it("starts a moved-up cloud reading before the others waiting for a slot", async () => {
    await Promise.all(["c", "d", "e"].map((id) => docs.put(record(id))));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const started: string[] = [];
    vi.mocked(synthesize).mockImplementation(async (req) => {
      if (!started.includes(req.docId!)) started.push(req.docId!);
      await gate;
      const audio = new Blob(["audio"]);
      await audioCache.put({ key: cacheKey(req), blob: audio, mime: "audio/mpeg", duration: 1, createdAt: 0 });
      return { source: "api", audio, duration: 1 };
    });
    usePreparation.getState().enqueue(["a", "b", "c", "d", "e"].map(record), [OPENAI_VOICES[0]]);
    await vi.waitFor(() => expect(started).toEqual(["a", "b", "c"]));
    const last = usePreparation.getState().jobs[4];
    await usePreparation.getState().prioritize(last.id);
    expect(usePreparation.getState().jobs[0]).toMatchObject({ id: last.id, status: "queued", prioritized: true });
    expect(prioritizePreparation).not.toHaveBeenCalled();
    release();
    await settled();
    expect(started).toEqual(["a", "b", "c", "e", "d"]);
  });

  it("prepares cloud voices even when all VoiceStudio slots are occupied", async () => {
    const pending = holdBackgroundJobs();
    usePreparation.getState().enqueue([record("a"), record("b")], [bella, jasper]);
    await vi.waitFor(() => expect(pending).toHaveLength(4));
    usePreparation.getState().enqueue([record("a")], [OPENAI_VOICES[0], FISH_PRESET_VOICES[0]]);
    await vi.waitFor(() => expect(usePreparation.getState().jobs.slice(4).map((job) => job.status)).toEqual(["ready", "ready"]));
    expect(pending).toHaveLength(4);
    usePreparation.getState().cancelAll();
    await settled();
  });

  it("prepares every document/voice pair, deduplicates pending jobs, and preserves document voices", async () => {
    expect(usePreparation.getState().enqueue([record("a"), record("b")], [bella, jasper])).toBe(4);
    expect(usePreparation.getState().enqueue([record("a")], [bella])).toBe(0);
    await settled();
    expect(usePreparation.getState().jobs.map((job) => [job.docId, job.voice.id, job.status, job.done, job.total])).toEqual([
      ["a", bella.id, "ready", 2, 2], ["a", jasper.id, "ready", 2, 2], ["b", bella.id, "ready", 2, 2], ["b", jasper.id, "ready", 2, 2],
    ]);
    expect(await saved()).toEqual(savedOf(["a", "b"], [bella, jasper]));
    expect((await docs.get("a"))?.voice).toBeNull();
  });

  it("reports a failed reading and continues preparing the next one", async () => {
    vi.mocked(synthesize).mockRejectedValueOnce(new Error("Server refused"));
    usePreparation.getState().enqueue([record("a"), record("b")], [bella]);
    await settled();
    expect(usePreparation.getState().jobs.map((j) => [j.status, j.message])).toEqual([["error", "Server refused"], ["ready", undefined]]);
  });

  it("does not claim success when audio could not be saved", async () => {
    vi.mocked(synthesize).mockResolvedValue({ source: "api", audio: new Blob(["audio"]), duration: 1 });
    usePreparation.getState().enqueue([record("a")], [bella]);
    await settled();
    expect(usePreparation.getState().jobs[0]).toMatchObject({ status: "error", done: 0, message: expect.stringContaining("storage") });
  });

  it("cancels active and queued jobs for a removed document without stopping other documents", async () => {
    const pending = holdBackgroundJobs();
    usePreparation.getState().enqueue([record("a"), record("b")], [bella, jasper]);
    await vi.waitFor(() => expect(pending).toHaveLength(4));
    // b has one reading on a machine and one waiting for a machine.
    pending[2].activate("Mac");
    usePreparation.getState().cancelDocument("b");
    await docs.delete("b");
    expect(pending.map((job) => job.signal.aborted)).toEqual([false, false, true, true]);
    pending.forEach((job) => job.release());
    await settled();
    expect(usePreparation.getState().jobs.map((j) => j.status)).toEqual(["ready", "ready", "cancelled", "cancelled"]);
    expect(await docs.get("b")).toBeUndefined();
    // Cancelling sends nothing new to the server.
    expect(pending).toHaveLength(4);
  });

  it("aborts every active reading on cancel all and allows new work afterwards", async () => {
    const pending = holdBackgroundJobs();
    usePreparation.getState().enqueue([record("a"), record("b")], [bella, jasper]);
    await vi.waitFor(() => expect(pending).toHaveLength(4));
    usePreparation.getState().cancelAll();
    expect(pending.every((job) => job.signal.aborted)).toBe(true);
    expect(usePreparation.getState().jobs.every((job) => job.status === "cancelled")).toBe(true);
    usePreparation.getState().enqueue([record("b")], [jasper]);
    await vi.waitFor(() => expect(pending).toHaveLength(5));
    pending[4].release();
    await settled();
    expect(usePreparation.getState().jobs.at(-1)?.status).toBe("ready");
  });

  it("saves a Patois adaptation without changing a document's selected voice", async () => {
    vi.mocked(preparePatois).mockImplementationOnce(async (rec) => ({ ...rec, patois: { sourceText: rec.text, text: "Wah gwaan.", version: 1 } }));
    usePreparation.getState().enqueue([record("a")], [FISH_PRESET_VOICES.find((v) => v.id === JAMAICAN_PATOIS_VOICE_ID)!]);
    await settled();
    expect(await docs.get("a")).toMatchObject({ voice: null, patois: { text: "Wah gwaan." } });
    expect(synthesize).toHaveBeenCalledWith(expect.objectContaining({ text: "Wah gwaan.", voice: JAMAICAN_PATOIS_VOICE_ID }));
    expect(prepareInBackground).not.toHaveBeenCalled();
  });
});
