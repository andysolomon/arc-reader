import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PreparationService } from "./vite.prepare";
import { PreparationWorkers } from "./vite.preparation-workers";
import { SpeechActivity } from "./vite.speech-activity";
import type { PreparationRequest } from "./src/engine/preparation";
import { mp3VoicedShare, opusVoicedShare } from "./vite.voicing";
import { readOggOpus, readWebmOpus } from "./src/lib/webmOpus";

vi.mock("./vite.voicing", () => ({ mp3VoicedShare: vi.fn(async () => undefined), opusVoicedShare: vi.fn(async () => undefined) }));

const item = (text: string): PreparationRequest => ({ key: text, text, voice: "v", engine: "kittentts", protocol: "openai" });
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
};

describe("server-owned audio preparation", () => {
  let directory: string, upstream: Server, env: Record<string, string>;
  let calls: { path: string; body: Record<string, unknown>; authorization?: string; origin?: string }[];
  let gate: ReturnType<typeof deferred> | undefined;
  let rejectSpeech: boolean;
  let refuseOnce: Set<unknown>;
  let unavailable: boolean;
  /** What the speech server sends for an Opus request; MP3 when unset, as a server that ignores the format would. */
  let opusReply: { type: string; body: Buffer } | undefined;
  let activeSpeech: number, peakSpeech: number;
  let secondary: Server | undefined;
  let secondaryGate: ReturnType<typeof deferred> | undefined;
  let discoveryGate: ReturnType<typeof deferred> | undefined;
  let primaryAssignmentGate: ReturnType<typeof deferred> | undefined;
  let secondaryCalls: string[];
  let secondaryUnavailable: boolean, secondaryDiscoveries: number;
  let phonon: Server | undefined;
  let phononGate: ReturnType<typeof deferred> | undefined;
  let phononCalls: { path: string; body: Record<string, unknown>; authorization?: string }[];
  let phononActive: number, phononPeak: number;
  const spoken = (text: string): PreparationRequest => ({ key: `phonon:${text}`, text, voice: "phonon:Captain Silas Blackwater", engine: "phonon", protocol: "openai" });
  async function addPhonon() {
    phonon = createServer(async (req, res) => {
      const buffers: Buffer[] = [];
      for await (const chunk of req) buffers.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(buffers).toString() || "{}") as Record<string, unknown>;
      phononCalls.push({ path: req.url!, body, authorization: req.headers.authorization });
      phononPeak = Math.max(phononPeak, ++phononActive);
      res.once("finish", () => { phononActive--; });
      await phononGate?.promise;
      res.setHeader("content-type", "audio/mpeg");
      res.end(`phonon:${body.input}`);
    });
    await new Promise<void>((resolve) => phonon!.listen(0, "127.0.0.1", resolve));
    env.PHONON_URL = `http://127.0.0.1:${(phonon.address() as AddressInfo).port}/`;
  }
  async function addSecondary() {
    secondary = createServer(async (req, res) => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/engines") {
        secondaryDiscoveries++;
        await discoveryGate?.promise;
        if (secondaryUnavailable) { res.writeHead(503); return res.end("{}"); }
        return res.end(JSON.stringify({ tts: { active: "kittentts", backends: [{ id: "kittentts", available: true }] } }));
      }
      if (req.url === "/profiles") return res.end("[]");
      const buffers: Buffer[] = [];
      for await (const chunk of req) buffers.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(buffers).toString()) as { input: string };
      secondaryCalls.push(body.input);
      expect(req.headers.authorization).toBe("Bearer secondary-secret");
      await secondaryGate?.promise;
      res.setHeader("content-type", "audio/mpeg");
      res.end(`secondary:${body.input}`);
    });
    await new Promise<void>((resolve) => secondary!.listen(0, "127.0.0.1", resolve));
    env.VOICESTUDIO_NAME = "Mac";
    env.VOICESTUDIO_SECONDARY_URL = `http://127.0.0.1:${(secondary.address() as AddressInfo).port}`;
    env.VOICESTUDIO_SECONDARY_API_KEY = "secondary-secret";
  }
  beforeEach(async () => {
    calls = []; gate = undefined; rejectSpeech = false; refuseOnce = new Set(); unavailable = false;
    activeSpeech = 0; peakSpeech = 0;
    secondary = undefined; secondaryGate = undefined; discoveryGate = undefined; secondaryCalls = [];
    primaryAssignmentGate = undefined;
    secondaryUnavailable = false; secondaryDiscoveries = 0;
    phonon = undefined; phononGate = undefined; phononCalls = []; phononActive = 0; phononPeak = 0;
    opusReply = undefined;
    directory = await mkdtemp(join(tmpdir(), "readaloud-preparation-"));
    upstream = createServer(async (req, res) => {
      const buffers: Buffer[] = [];
      for await (const chunk of req) buffers.push(Buffer.from(chunk));
      calls.push({ path: req.url!, body: JSON.parse(Buffer.concat(buffers).toString() || "{}"), authorization: req.headers.authorization, origin: req.headers.origin });
      if (req.url !== "/engines") {
        peakSpeech = Math.max(peakSpeech, ++activeSpeech);
        res.once("finish", () => { activeSpeech--; });
      }
      await gate?.promise;
      if (req.url === "/engines") {
        res.setHeader("content-type", "application/json");
        return res.end(JSON.stringify({ tts: { active: "kittentts", backends: [{ id: "kittentts", supports_cloning: false }] } }));
      }
      if (unavailable) {
        res.writeHead(503);
        return res.end();
      }
      if (rejectSpeech || refuseOnce.delete(calls.at(-1)!.body.input)) {
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ detail: "Model terms need acceptance" }));
      }
      if (opusReply && calls.at(-1)!.body.response_format === "opus") {
        res.writeHead(200, { "content-type": opusReply.type });
        return res.end(opusReply.body);
      }
      res.writeHead(200, { "content-type": "audio/mpeg", "x-duration": "2" });
      res.end(`audio:${calls.at(-1)!.body.input || calls.at(-1)!.body.text}`);
    });
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    // The tests' speech servers share this computer; its real CPU pressure must not decide them.
    env = { VOICESTUDIO_URL: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`, VOICESTUDIO_API_KEY: "server-secret", PREPARATION_PRESSURE_FILE: join(directory, "no-pressure") };
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    gate?.resolve();
    secondaryGate?.resolve();
    discoveryGate?.resolve();
    primaryAssignmentGate?.resolve();
    phononGate?.resolve();
    if (phonon) await new Promise<void>((resolve) => phonon!.close(() => resolve()));
    if (secondary) await new Promise<void>((resolve) => secondary!.close(() => resolve()));
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });

  it("renders the whole document without a client polling, retains audio, and restores it after restart", async () => {
    const service = new PreparationService(env, directory);
    gate = deferred();
    const job = await service.submit({ requests: [item("first"), item("second"), item("third")], start: 1 });
    expect(job.state).toBe("running");
    await expect.poll(() => calls.length).toBe(1);
    gate.resolve();
    // No progress request or audio fetch drives the next passage.
    await expect.poll(() => calls.length).toBe(3);
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["second", "third", "first"]);
    expect(calls.every((call) => call.authorization === "Bearer server-secret" && !call.origin)).toBe(true);
    const restarted = new PreparationService(env, directory);
    expect(await restarted.get(job.id)).toMatchObject({ state: "done", done: 3, total: 3 });
    const audio = await restarted.audio(job.id, 0);
    expect(audio.body.toString()).toBe("audio:first");
    expect(audio.duration).toBe("2");
    expect(calls).toHaveLength(3);
  });

  it("shares in-flight work with playback and cancels the remaining passages explicitly", async () => {
    const service = new PreparationService(env, directory);
    gate = deferred();
    const job = await service.submit({ requests: [item("first"), item("second")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const playback = service.audio(job.id, 0);
    const duplicate = await service.submit({ requests: [{ ...item("first"), cached: true }, item("second")], start: 1 });
    expect(duplicate.id).toBe(job.id);
    await service.cancel(job.id);
    gate.resolve();
    expect((await playback).body.toString()).toBe("audio:first");
    await expect.poll(async () => (await service.get(job.id)).done).toBe(1);
    expect(await service.get(job.id)).toMatchObject({ state: "cancelled", done: 1 });
    await expect(service.audio(job.id, 1)).rejects.toThrow("cancelled");
    expect(calls).toHaveLength(1);
  });

  it("pauses background passages while someone is listening on the same machine", async () => {
    const activity = new SpeechActivity(150);
    const service = new PreparationService(env, directory, activity);
    gate = deferred();
    const job = await service.submit({ requests: [item("first"), item("second"), item("third")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    // A reader's live request arrives through the proxy while the first passage renders.
    const end = activity.begin(env.VOICESTUDIO_URL);
    gate.resolve();
    await expect.poll(async () => (await service.get(job.id)).done).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls).toHaveLength(1);
    // Playback of this job's own passages is never held back.
    expect((await service.audio(job.id, 0)).body.toString()).toBe("audio:first");
    expect(calls).toHaveLength(1);
    end();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls).toHaveLength(1);
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["first", "second", "third"]);
  });

  it("does not pause for listening on a different machine", async () => {
    const activity = new SpeechActivity(10_000);
    const service = new PreparationService(env, directory, activity);
    activity.begin("http://127.0.0.1:1");
    const job = await service.submit({ requests: [item("first"), item("second")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(calls).toHaveLength(2);
  });

  it("finishes one whole reading before starting another voice on the same machine", async () => {
    const service = new PreparationService(env, directory);
    gate = deferred();
    const first = await service.submit({ requests: [item("a1"), item("a2"), item("a3")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const second = await service.submit({ requests: [item("b1"), item("b2")].map((r) => ({ ...r, voice: "other" })), start: 0 });
    expect(await service.get(second.id)).toMatchObject({ state: "running", queued: true });
    gate.resolve();
    await expect.poll(async () => (await service.get(first.id)).state).toBe("done");
    await expect.poll(async () => (await service.get(second.id)).state).toBe("done");
    const order = calls.map((call) => call.body.input);
    expect(order).toEqual(["a1", "a2", "a3", "b1", "b2"]);
    expect(order.filter((text) => String(text).startsWith("a"))).toEqual(["a1", "a2", "a3"]);
    expect(order.filter((text) => String(text).startsWith("b"))).toEqual(["b1", "b2"]);
    expect(peakSpeech).toBe(1);
  });

  it("prepares a reading a reader moved up before the ones that arrived earlier", async () => {
    const service = new PreparationService(env, directory);
    gate = deferred();
    const first = await service.submit({ requests: [item("a1"), item("a2")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const second = await service.submit({ requests: [item("b1")].map((r) => ({ ...r, voice: "other" })), start: 0 });
    const third = await service.submit({ requests: [item("c1")].map((r) => ({ ...r, voice: "third" })), start: 0 });
    expect(await service.get(second.id)).toMatchObject({ queued: true, ahead: 0, busy: true });
    expect(await service.get(third.id)).toMatchObject({ queued: true, ahead: 1, busy: true });
    expect(await service.prioritize(third.id)).toMatchObject({ queued: true, ahead: 0, prioritized: true });
    expect(await service.get(second.id)).toMatchObject({ queued: true, ahead: 1 });
    expect((await service.get(second.id)).prioritized).toBeUndefined();
    // The reading in progress is unaffected, and so is a reading that is already running.
    expect(await service.prioritize(first.id)).toMatchObject({ queued: false });
    gate.resolve();
    await expect.poll(async () => (await service.get(second.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["a1", "a2", "c1", "b1"]);
    // The move is stored with the reading, so it survives a web-server restart.
    gate = deferred();
    await service.submit({ requests: [item("d1")], start: 0 });
    await expect.poll(() => calls.length).toBe(5);
    const late = await service.submit({ requests: [item("f1")], start: 0 });
    await service.prioritize(late.id);
    expect(JSON.parse(await readFile(join(directory, `job-${late.id}.json`), "utf8")).priority).toBeGreaterThan(0);
  });

  it("starts a reading now by pausing the one in progress after its passage, then resumes it", async () => {
    const service = new PreparationService(env, directory);
    gate = deferred();
    const first = await service.submit({ requests: [item("a1"), item("a2"), item("a3")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const second = await service.submit({ requests: [item("b1"), item("b2")].map((r) => ({ ...r, voice: "other" })), start: 0 });
    const third = await service.submit({ requests: [item("c1")].map((r) => ({ ...r, voice: "third" })), start: 0 });
    await service.prioritize(third.id, true);
    gate.resolve();
    await expect.poll(async () => (await service.get(third.id)).state).toBe("done");
    // The paused reading keeps its audio and goes back to its place in the queue.
    await expect.poll(async () => (await service.get(first.id)).state).toBe("done");
    await expect.poll(async () => (await service.get(second.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["a1", "c1", "a2", "a3", "b1", "b2"]);
    expect(peakSpeech).toBe(1);
  });

  it("keeps the speech server's Opus, repackaged as WebM, and checks it for garbled speech", async () => {
    const ogg = await readFile(new URL("./tests/fixtures/voiced.opus", import.meta.url));
    opusReply = { type: "audio/ogg", body: ogg };
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [item("first")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(calls.map((call) => call.body.response_format)).toEqual(["opus"]);
    const audio = await new PreparationService(env, directory).audio(job.id, 0);
    expect(audio.type).toBe("audio/webm");
    // The same Opus packets, moved from one file to the other.
    const packets = (stream: ReturnType<typeof readOggOpus>) => stream!.packets.map((packet) => Buffer.from(packet).toString("base64"));
    expect(packets(readWebmOpus(audio.body))).toEqual(packets(readOggOpus(ogg)));
    expect(vi.mocked(opusVoicedShare)).toHaveBeenCalledWith(audio.body, "ffmpeg");
  });

  it("batches completed clips with their keys and timing metadata, stopping at the byte limit", async () => {
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: ["first", "device only", "large", "last"].map(text => ({ ...item(text), cached: true })), start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    const clip = { body: Buffer.from("clip"), type: "audio/mpeg", duration: "1", words: "[[0,1]]" };
    await service.publish(job.id, 0, clip);
    await service.publish(job.id, 2, { ...clip, body: Buffer.alloc(4 * 1024 * 1024) });
    await service.publish(job.id, 3, clip);
    const first = await (await service.audioBatch(job.id, [0, 1, 2, 3])).formData();
    expect(JSON.parse(String(first.get("manifest")))).toEqual({
      count: 2, clips: [{ index: 0, key: "first", duration: "1", words: "[[0,1]]" }],
    });
    expect(await (first.get("0") as Blob).text()).toBe("clip");
    const next = await (await service.audioBatch(job.id, [2, 3])).formData();
    expect(JSON.parse(String(next.get("manifest"))).count).toBe(1);
    expect((next.get("2") as Blob).size).toBe(4 * 1024 * 1024);
    expect(calls).toHaveLength(0);
    await expect(service.audioBatch(job.id, [-1])).rejects.toMatchObject({ status: 400 });
    await expect(service.audioBatch(job.id, Array(33).fill(0))).rejects.toMatchObject({ status: 400 });
  });

  it("asks for MP3 when the speech server's Opus can't be read", async () => {
    opusReply = { type: "audio/ogg", body: Buffer.from("not an ogg file") };
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [item("first")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(calls.map((call) => call.body.response_format)).toEqual(["opus", "mp3"]);
    const audio = await service.audio(job.id, 0);
    expect(audio).toMatchObject({ type: "audio/mpeg" });
    expect(audio.body.toString()).toBe("audio:first");
  });

  it("serves cached audio immediately while another voice is rendering", async () => {
    const service = new PreparationService(env, directory);
    const cached = await service.submit({ requests: [item("cached")], start: 0 });
    await expect.poll(async () => (await service.get(cached.id)).state).toBe("done");
    gate = deferred();
    const rendering = await service.submit({ requests: [item("slow")], start: 0 });
    await expect.poll(() => calls.length).toBe(2);
    let downloaded = false;
    const audio = service.audio(cached.id, 0).then((result) => { downloaded = true; return result; });
    await expect.poll(() => downloaded).toBe(true);
    expect((await audio).body.toString()).toBe("audio:cached");
    expect((await service.get(rendering.id)).done).toBe(0);
    gate.resolve();
    await expect.poll(async () => (await service.get(rendering.id)).state).toBe("done");
  });

  it("uses one reading on each machine and queues the rest until a whole reading finishes", async () => {
    await addSecondary();
    gate = deferred(); secondaryGate = deferred();
    const service = new PreparationService(env, directory);
    const first = await service.submit({ requests: [item("mac1"), item("mac2")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const second = await service.submit({ requests: [item("cpu1"), item("cpu2")], start: 0 });
    await expect.poll(() => secondaryCalls.length).toBe(1);
    const third = await service.submit({ requests: [item("next")], start: 0 });
    expect(await service.get(first.id)).toMatchObject({ worker: "Mac", queued: false });
    expect(await service.get(second.id)).toMatchObject({ worker: "Omarchy", queued: false });
    expect(await service.get(third.id)).toMatchObject({ queued: true });
    expect(secondaryCalls).toEqual(["cpu1"]);
    gate.resolve();
    await expect.poll(async () => (await service.get(third.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["mac1", "mac2", "next"]);
    expect(await service.get(second.id)).toMatchObject({ worker: "Omarchy", done: 0 });
    secondaryGate.resolve();
    await expect.poll(async () => (await service.get(second.id)).state).toBe("done");
    expect(secondaryCalls).toEqual(["cpu1", "cpu2"]);
    expect(peakSpeech).toBe(1);
    // Cache retrieval must follow the machine that actually rendered the voice,
    // including after a web-server restart.
    const restarted = new PreparationService(env, directory);
    expect((await restarted.audio(second.id, 0)).body.toString()).toBe("secondary:cpu1");
    expect(secondaryCalls).toHaveLength(2);
  });

  it("gives an idle Mac priority even if secondary assignment could finish first", async () => {
    await addSecondary();
    gate = deferred(); secondaryGate = deferred(); primaryAssignmentGate = deferred();
    // Delay the primary's reservation to prove priority does not depend on the
    // relative timing of the two asynchronous worker schedulers.
    vi.spyOn(PreparationWorkers.prototype, "supports").mockImplementation(async (worker) => {
      if (worker.id === "primary") await primaryAssignmentGate!.promise;
      return true;
    });
    const service = new PreparationService(env, directory);
    const first = await service.submit({ requests: [item("preferred")], start: 0 });
    expect(await service.get(first.id)).toMatchObject({ queued: true });
    expect(secondaryCalls).toEqual([]);
    primaryAssignmentGate.resolve();
    await expect.poll(() => calls.length).toBe(1);
    expect(await service.get(first.id)).toMatchObject({ worker: "Mac", queued: false });
    const overflow = await service.submit({ requests: [item("overflow")], start: 0 });
    await expect.poll(() => secondaryCalls.length).toBe(1);
    expect(await service.get(overflow.id)).toMatchObject({ worker: "Omarchy", queued: false });
    gate.resolve(); secondaryGate.resolve();
    await expect.poll(async () => (await service.get(first.id)).state).toBe("done");
    await expect.poll(async () => (await service.get(overflow.id)).state).toBe("done");
    expect(peakSpeech).toBe(1);
  });

  it("keeps an incompatible saved voice queued for the primary machine", async () => {
    await addSecondary();
    gate = deferred();
    const service = new PreparationService(env, directory);
    const first = await service.submit({ requests: [item("first")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const incompatible = await service.submit({ requests: [{ ...item("saved"), profile: true, engine: "omnivoice" }], start: 0 });
    const compatible = await service.submit({ requests: [item("preset")], start: 0 });
    await expect.poll(async () => (await service.get(compatible.id)).state).toBe("done");
    expect(await service.get(incompatible.id)).toMatchObject({ queued: true, done: 0 });
    expect(secondaryCalls).toEqual(["preset"]);
    await service.cancel(incompatible.id);
    gate.resolve();
    await expect.poll(async () => (await service.get(first.id)).state).toBe("done");
  });

  it("gives a free Mac the reading only it can prepare and leaves the shared one for the secondary", async () => {
    await addSecondary();
    const macGate = deferred(); gate = macGate; secondaryGate = deferred();
    const service = new PreparationService(env, directory);
    await service.submit({ requests: [item("mac")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    await service.submit({ requests: [item("cpu")], start: 0 });
    await expect.poll(() => secondaryCalls.length).toBe(1);
    const shared = await service.submit({ requests: [item("preset")], start: 0 });
    const macOnly = await service.submit({ requests: [{ ...item("saved"), engine: "omnivoice" }], start: 0 });
    await expect.poll(async () => (await service.get(macOnly.id)).waitingFor).toBe("Mac");
    expect(await service.get(shared.id)).toMatchObject({ queued: true });
    expect(await service.get(shared.id)).not.toHaveProperty("waitingFor");
    // The Mac frees up first; its next passage then waits on a new gate.
    gate = deferred();
    macGate.resolve();
    await expect.poll(() => calls.filter((call) => call.path !== "/engines").map((call) => call.body.input)).toEqual(["mac", "saved"]);
    expect(await service.get(shared.id)).toMatchObject({ queued: true });
    secondaryGate.resolve();
    await expect.poll(async () => (await service.get(shared.id)).state).toBe("done");
    expect(secondaryCalls).toEqual(["cpu", "preset"]);
    gate.resolve();
    await expect.poll(async () => (await service.get(macOnly.id)).state).toBe("done");
  });

  it("does not delay the Mac's next reading while secondary discovery is stalled", async () => {
    await addSecondary();
    gate = deferred(); discoveryGate = deferred();
    const service = new PreparationService(env, directory);
    const first = await service.submit({ requests: [item("first")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const next = await service.submit({ requests: [item("next")], start: 0 });
    await expect.poll(() => secondaryDiscoveries).toBe(1);
    gate.resolve();
    await expect.poll(async () => (await service.get(next.id)).state).toBe("done");
    expect((await service.get(first.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["first", "next"]);
    expect(secondaryCalls).toEqual([]);
    discoveryGate.resolve();
  });

  it("keeps a cancelled machine reserved until its in-flight passage finishes", async () => {
    gate = deferred();
    const service = new PreparationService(env, directory);
    const first = await service.submit({ requests: [item("first"), item("unused")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const second = await service.submit({ requests: [item("next")], start: 0 });
    await service.cancel(first.id);
    expect(await service.get(second.id)).toMatchObject({ queued: true });
    gate.resolve();
    await expect.poll(async () => (await service.get(second.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["first", "next"]);
    expect(peakSpeech).toBe(1);
  });

  it("does not let playback start a queued voice on an occupied machine", async () => {
    gate = deferred();
    const service = new PreparationService(env, directory);
    const first = await service.submit({ requests: [item("first"), item("second")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const queued = await service.submit({ requests: [item("queued")], start: 0 });
    const playback = service.audio(queued.id, 0);
    expect(await service.get(queued.id)).toMatchObject({ queued: true });
    gate.resolve();
    expect((await playback).body.toString()).toBe("audio:queued");
    await expect.poll(async () => (await service.get(queued.id)).state).toBe("done");
    expect((await service.get(first.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["first", "second", "queued"]);
  });

  it("keeps shared queued work when one of its documents is cancelled", async () => {
    const service = new PreparationService(env, directory);
    gate = deferred();
    const blocker = await service.submit({ requests: [item("blocker")], start: 0 });
    await expect.poll(() => calls.length).toBe(1);
    const first = await service.submit({ requests: [item("shared"), item("unused")], start: 0 });
    const second = await service.submit({ requests: [item("shared"), item("second")], start: 0 });
    await service.cancel(first.id);
    gate.resolve();
    await expect.poll(async () => (await service.get(second.id)).state).toBe("done");
    await expect.poll(async () => (await service.get(blocker.id)).state).toBe("done");
    expect((await service.get(first.id)).state).toBe("cancelled");
    expect(calls.map((call) => call.body.input)).toEqual(["blocker", "shared", "second"]);
  });

  it("resumes a persisted running job from its remaining passages", async () => {
    const id = "12345678-1234-1234-1234-123456789abc";
    await writeFile(join(directory, `job-${id}.json`), JSON.stringify({ id, requests: [item("first"), item("second")], completed: [0], start: 0, done: 1, total: 2, state: "running" }));
    const service = new PreparationService(env, directory);
    await expect.poll(async () => (await service.get(id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["second"]);
  });

  it("keeps a restored job running until the speech server is available again", async () => {
    const id = "12345678-1234-1234-1234-123456789abc";
    await writeFile(join(directory, `job-${id}.json`), JSON.stringify({ id, requests: [item("first"), item("second")], completed: [0], start: 0, done: 1, total: 2, state: "running" }));
    unavailable = true;
    const service = new PreparationService(env, directory);
    await expect.poll(() => calls.length).toBe(1);
    expect(await service.get(id)).toMatchObject({ state: "running", done: 1 });
    unavailable = false;
    await expect.poll(async () => (await service.get(id)).state, { timeout: 5000 }).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["second", "second"]);
  });

  it("restores an assigned secondary job and reconnects without moving its partial audio to the Mac", async () => {
    await addSecondary();
    const id = "12345678-1234-1234-1234-123456789abc";
    await writeFile(join(directory, `job-${id}.json`), JSON.stringify({ id, requests: [item("saved"), item("remaining")],
      completed: [0], start: 0, done: 1, total: 2, state: "running", workerId: "secondary" }));
    secondaryUnavailable = true;
    const service = new PreparationService(env, directory);
    await expect.poll(() => secondaryDiscoveries).toBe(1);
    expect(await service.get(id)).toMatchObject({ state: "running", queued: true, done: 1 });
    secondaryUnavailable = false;
    await expect.poll(async () => (await service.get(id)).state, { timeout: 7000 }).toBe("done");
    expect(await service.get(id)).toMatchObject({ worker: "Omarchy", done: 2 });
    expect(secondaryCalls).toEqual(["remaining"]);
    expect(calls).toEqual([]);
  }, 10_000);

  it("retries a dropped upstream connection without losing the job", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("fetch failed"));
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [item("first")], start: 0 });
    await expect.poll(() => vi.mocked(fetch).mock.calls.length).toBe(1);
    expect(await service.get(job.id)).toMatchObject({ state: "running", done: 0 });
    await expect.poll(async () => (await service.get(job.id)).state, { timeout: 5000 }).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["first"]);
  });

  it("asks again for a garbled passage and stores the clean take", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(mp3VoicedShare).mockResolvedValueOnce(0.05).mockResolvedValueOnce(0.7);
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [item("garbled once")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["garbled once", "garbled once"]);
    expect((await new PreparationService(env, directory).audio(job.id, 0)).body.toString()).toBe("audio:garbled once");
  });

  it("keeps the best of three garbled takes rather than failing the passage", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(mp3VoicedShare).mockResolvedValueOnce(0.05).mockResolvedValueOnce(0.15).mockResolvedValueOnce(0.01);
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [item("12")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(calls).toHaveLength(3);
  });

  it("reports upstream failures without claiming the document was prepared", async () => {
    rejectSpeech = true;
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [item("first"), item("second")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("error");
    expect(await service.get(job.id)).toMatchObject({ done: 0, error: "Model terms need acceptance" });
    expect(calls).toHaveLength(1);
  });

  it("asks again for a passage the speech server refuses partway through a reading", async () => {
    refuseOnce.add("second");
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [item("first"), item("second"), item("third")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state, { timeout: 5000 }).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["first", "second", "second", "third"]);
  });

  it("does not generate browser-cached passages or accept paid engines", async () => {
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [{ ...item("first"), cached: true }, item("second")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(calls.map((call) => call.body.input)).toEqual(["second"]);
    const listed = (await service.list()).jobs.find((entry) => entry.id === job.id)!;
    expect(listed).toMatchObject({ keys: ["first", "second"], available: [1], engine: "kittentts", voice: "v", state: "done" });
    expect(listed).not.toHaveProperty("requests");
    expect((await new PreparationService(env, directory).list()).jobs[0]).toMatchObject({ id: job.id, available: [1] });
    await expect(service.audio(job.id, 0)).rejects.toThrow("already cached");
    await service.publish(job.id, 0, { body: Buffer.from("original-device-audio"), type: "audio/mpeg", duration: "2" });
    expect((await service.list()).jobs[0]).toMatchObject({ available: [0, 1], deviceOnly: [] });
    expect((await service.audio(job.id, 0)).body.toString()).toBe("original-device-audio");
    const restored = new PreparationService(env, directory);
    expect((await restored.audio(job.id, 0)).body.toString()).toBe("original-device-audio");
    expect(calls.map((call) => call.body.input)).toEqual(["second"]);
    await expect(service.submit({ requests: [{ ...item("paid"), engine: "openai" }], start: 0 })).rejects.toThrow("VoiceStudio");
    await expect(service.submit({ requests: [item("bad")], start: -1 })).rejects.toThrow("Invalid");
  });

  it("renders a Phonon reading on the Phonon server with the voice's own name", async () => {
    await addPhonon();
    const service = new PreparationService({ ...env, VITE_PHONON_TTS_MODEL: "gradium/phonon-test" }, directory);
    const job = await service.submit({ requests: [spoken("first"), spoken("second")], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(await service.get(job.id)).toMatchObject({ done: 2, total: 2, worker: "Phonon" });
    expect(phononCalls.map((call) => [call.path, call.body])).toEqual(["first", "second"].map((input) => [
      "/v1/audio/speech", { model: "gradium/phonon-test", input, voice: "Captain Silas Blackwater", response_format: "opus" },
    ]));
    // VoiceStudio's key never leaves for another server, and VoiceStudio hears nothing.
    expect(phononCalls.every((call) => !call.authorization)).toBe(true);
    expect(calls).toHaveLength(0);
    expect((await service.audio(job.id, 1)).body.toString()).toBe("phonon:second");
    expect((await new PreparationService(env, directory).list()).jobs[0]).toMatchObject({ id: job.id, engine: "phonon", voice: "phonon:Captain Silas Blackwater", available: [0, 1] });
  });

  it("prepares on Phonon and VoiceStudio side by side, one reading each", async () => {
    await addPhonon();
    await addSecondary();
    const service = new PreparationService(env, directory);
    gate = deferred(); phononGate = deferred();
    const mac = await service.submit({ requests: [item("mac")], start: 0 });
    const first = await service.submit({ requests: [spoken("first")], start: 0 });
    const queued = await service.submit({ requests: [spoken("queued")], start: 0 });
    await expect.poll(() => [calls.filter((call) => call.path !== "/engines").length, phononCalls.length]).toEqual([1, 1]);
    // The second Phonon reading waits for Phonon even though the secondary machine is idle.
    expect(await service.get(queued.id)).toMatchObject({ state: "running", queued: true, waitingFor: "Phonon" });
    expect(secondaryCalls).toEqual([]);
    phononGate.resolve();
    await expect.poll(async () => (await service.get(queued.id)).state).toBe("done");
    expect(await service.get(first.id)).toMatchObject({ state: "done", worker: "Phonon" });
    // The Mac's reading was never moved to Phonon and is still its own.
    expect(await service.get(mac.id)).toMatchObject({ state: "running", done: 0, worker: "Mac" });
    expect(phononCalls.map((call) => call.body.input)).toEqual(["first", "queued"]);
    gate.resolve();
    await expect.poll(async () => (await service.get(mac.id)).state).toBe("done");
    expect(phononCalls).toHaveLength(2);
  });

  it("returns a missing Phonon clip to the live path while another reading occupies the preparation slot", async () => {
    await addPhonon();
    phononGate = deferred();
    const service = new PreparationService(env, directory);
    const blocker = await service.submit({ requests: [spoken("blocker")], start: 0 });
    await expect.poll(() => phononCalls.length).toBe(1);
    const job = await service.submit({ requests: [spoken("wanted")], start: 0 });
    await expect(service.audio(job.id, 0)).rejects.toMatchObject({ status: 410 });
    await service.cancel(job.id);
    await expect(service.audio(job.id, 0)).rejects.toMatchObject({ status: 410 });
    expect(phononCalls.map(call => call.body.input)).toEqual(["blocker"]);
    phononGate.resolve();
    await expect.poll(async () => (await service.get(blocker.id)).state).toBe("done");
  });

  it("pauses Phonon preparation while someone is listening to a Phonon voice", async () => {
    await addPhonon();
    const activity = new SpeechActivity(150);
    const service = new PreparationService(env, directory, activity);
    const end = activity.begin(env.PHONON_URL);
    const job = await service.submit({ requests: [spoken("first")], start: 0 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(phononCalls).toHaveLength(0);
    end();
    await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(phononCalls).toHaveLength(1);
  });

  it("prepares as many Phonon readings at once as it has slots, one passage each", async () => {
    await addPhonon();
    const service = new PreparationService({ ...env, PHONON_PREPARATION_SLOTS: "2" }, directory);
    phononGate = deferred();
    const first = await service.submit({ requests: [spoken("a1"), spoken("a2")], start: 0 });
    const second = await service.submit({ requests: [spoken("b1"), spoken("b2")], start: 0 });
    const third = await service.submit({ requests: [spoken("c1")], start: 0 });
    await expect.poll(() => phononCalls.map((call) => call.body.input)).toEqual(["a1", "b1"]);
    expect(await service.get(first.id)).toMatchObject({ queued: false, worker: "Phonon" });
    expect(await service.get(second.id)).toMatchObject({ queued: false, worker: "Phonon" });
    expect(await service.get(third.id)).toMatchObject({ queued: true, waitingFor: "Phonon", busy: true, ahead: 0 });
    phononGate.resolve();
    for (const job of [first, second, third]) await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(phononPeak).toBe(2);
    expect(phononCalls).toHaveLength(5);
  });

  it("holds back preparation on this computer while other programs need its CPU", async () => {
    await addPhonon();
    const pressure = join(directory, "pressure");
    // Replaced whole, as the kernel's file is: a check mid-write would read no pressure and free every slot.
    const busy = async (avg10: number) => {
      await writeFile(`${pressure}.next`, `some avg10=${avg10.toFixed(2)} avg60=0.00 avg300=0.00 total=1\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n`);
      await rename(`${pressure}.next`, pressure);
    };
    await busy(40);
    const service = new PreparationService({ ...env, PHONON_PREPARATION_SLOTS: "2", PREPARATION_PRESSURE_FILE: pressure, PREPARATION_PRESSURE_INTERVAL_MS: "30" }, directory);
    phononGate = deferred();
    const first = await service.submit({ requests: [spoken("a1"), spoken("a2")], start: 0 });
    const second = await service.submit({ requests: [spoken("b1"), spoken("b2")], start: 0 });
    // The first check gives up one slot: the earlier reading goes on, the later one is held.
    await expect.poll(async () => (await service.get(second.id)).held).toBe(true);
    expect(await service.get(second.id)).toMatchObject({ state: "running", queued: false, worker: "Phonon" });
    await expect.poll(() => phononCalls.map((call) => call.body.input)).toEqual(["a1"]);
    // Pressure stays high, so the next check gives up the other slot after the passage in hand.
    await new Promise((resolve) => setTimeout(resolve, 80));
    phononGate.resolve();
    await expect.poll(async () => (await service.get(first.id)).held).toBe(true);
    expect(phononCalls.map((call) => call.body.input)).toEqual(["a1"]);
    expect(await service.get(first.id)).toMatchObject({ state: "running", done: 1 });
    // Between the thresholds nothing changes.
    await busy(5);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(phononCalls).toHaveLength(1);
    // Once other programs ease off, both readings take their slots back.
    await busy(0.5);
    for (const job of [first, second]) await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    expect(await service.get(second.id)).not.toHaveProperty("held");
    expect(phononCalls).toHaveLength(4);
  });

  it("starts a reading now in the slot of the lowest-ranked reading, leaving the other running", async () => {
    await addPhonon();
    const service = new PreparationService({ ...env, PHONON_PREPARATION_SLOTS: "2" }, directory);
    phononGate = deferred();
    const first = await service.submit({ requests: [spoken("a1"), spoken("a2"), spoken("a3")], start: 0 });
    const second = await service.submit({ requests: [spoken("b1"), spoken("b2"), spoken("b3")], start: 0 });
    await expect.poll(() => phononCalls.length).toBe(2);
    const urgent = await service.submit({ requests: [spoken("c1")], start: 0 });
    await service.prioritize(urgent.id, true);
    phononGate.resolve();
    for (const job of [first, second, urgent]) await expect.poll(async () => (await service.get(job.id)).state).toBe("done");
    const order = phononCalls.map((call) => call.body.input);
    // The later reading gave way after its passage in hand; the earlier one never stopped.
    expect(order.indexOf("c1")).toBeLessThan(order.indexOf("b2"));
    expect(order.indexOf("a2")).toBeLessThan(order.indexOf("b2"));
    expect(order).toHaveLength(7);
  });

  it("refuses Phonon readings it cannot place", async () => {
    const without = new PreparationService(env, directory);
    await expect(without.submit({ requests: [spoken("first")], start: 0 })).rejects.toThrow("No Phonon server");
    await addPhonon();
    const service = new PreparationService(env, directory);
    await expect(service.submit({ requests: [spoken("first"), item("second")], start: 0 })).rejects.toThrow("Invalid");
    await expect(service.submit({ requests: [{ ...spoken("first"), profile: true }], start: 0 })).rejects.toThrow("Invalid");
    // A reading saved while Phonon was configured does not fall to VoiceStudio once it is gone.
    phononGate = deferred();
    const job = await service.submit({ requests: [spoken("first")], start: 0 });
    await expect.poll(() => phononCalls.length).toBe(1);
    const { PHONON_URL: _, ...rest } = env;
    const restored = new PreparationService(rest, directory);
    expect(await restored.get(job.id)).toMatchObject({ state: "error", error: expect.stringContaining("no longer configured") });
    expect(calls).toHaveLength(0);
  });

  it("checks cloning capabilities before rendering a saved profile", async () => {
    const service = new PreparationService(env, directory);
    const job = await service.submit({ requests: [{ ...item("first"), profile: true, engine: "omnivoice" }], start: 0 });
    await expect.poll(async () => (await service.get(job.id)).state).toBe("error");
    expect(await service.get(job.id)).toMatchObject({ done: 0, error: expect.stringContaining("cloning engine changed") });
    expect(calls.map((call) => call.path)).toEqual(["/engines"]);
  });
});
