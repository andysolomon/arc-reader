import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { writePrivate } from "./vite.files";
import type { Connect, Plugin } from "vite";
import type { PreparationRequest, PreparationStatus, SharedPreparation } from "./src/engine/preparation";
import { PHONON_ENGINE, PHONON_WORKER, forPhonon, PreparationWorkers, type PreparationWorker } from "./vite.preparation-workers";
import { SpeechActivity } from "./vite.speech-activity";
import { HostPressure } from "./vite.host-pressure";
import { mp3VoicedShare, opusVoicedShare } from "./vite.voicing";
import { isOggOpus, oggToWebm } from "./src/lib/webmOpus";
import { EXPIRED_PREPARATION, PREPARED_BATCH_SIZE, type PreparedBatchManifest } from "./src/lib/preparedBatch";
import { sendJson } from "./vite.json";
import { GARBLED_BELOW, GARBLED_RETRIES } from "./src/engine/voicing";

interface Job extends PreparationStatus {
  requests: PreparationRequest[];
  completed: number[];
  start: number;
  workerId?: string;
  createdAt?: number;
  /** When a reader moved it to the front of the queue; the latest move goes first. */
  priority?: number;
  /** It also takes its machine from the reading being prepared there, which resumes afterwards. */
  urgent?: boolean;
}
interface Audio { body: Buffer; type: string; duration?: string; words?: string; voiced?: number }
class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}
class RetryableError extends Error {}
type SpeechFormat = "opus" | "mp3";
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** Times a refused passage is asked for again in a reading the speech server has already rendered part of. */
const REFUSAL_RETRIES = 3;
const ALIAS = /^(alloy|ash|ballad|cedar|coral|echo|fable|marin|nova|onyx|sage|shimmer|verse)$/;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const signature = (requests: PreparationRequest[]) => digest(requests.map(({ cached: _, ...item }) => item));
/** Readings a reader moved up come first, the latest move leading; the rest keep arrival order. */
const inOrder = (a: Job, b: Job) => (b.priority || 0) - (a.priority || 0) || (a.createdAt || 0) - (b.createdAt || 0);

/** Disk-backed jobs belong to the web server, never to an HTTP connection. */
export class PreparationService {
  private jobs = new Map<string, Job>();
  private inflight = new Map<string, { promise: Promise<Audio>; consumers: Set<() => boolean> }>();
  private writes = new Map<string, Promise<void>>();
  /** Passages each machine is generating, at most its slots; the rest wait for a turn. */
  private generating = new Map<string, number>();
  private turns = new Map<string, Set<() => void>>();
  private active = new Map<string, PreparationWorker>();
  /** Readings held back because the computer their machine shares is busy. */
  private held = new Set<string>();
  private pressure: HostPressure;
  private changes = new Map<string, Set<() => void>>();
  private scheduling = new Map<string, Promise<void>>();
  /** Whether the overflow machine has each queued reading's voice; absent until discovery answers. */
  private overflow = new Map<string, boolean>();
  private retryTimer?: ReturnType<typeof setTimeout>;
  private uploaded = new Set<string>();
  private discovery: PreparationWorkers;
  private phononModel: string;
  private ffmpeg: string;
  private ready: Promise<void>;
  constructor(env: Record<string, string>, private directory = resolve(env.PREPARATION_DATA_DIR || ".readaloud-preparations"), private activity = new SpeechActivity()) {
    this.discovery = new PreparationWorkers(env);
    this.pressure = HostPressure.from(env);
    // The same model the bundle was built with, so prepared audio matches the device's cache keys.
    this.phononModel = env.VITE_PHONON_TTS_MODEL || "gradium/phonon-31m-en";
    this.ffmpeg = env.FFMPEG_PATH || "ffmpeg";
    this.ready = this.restore();
  }

  private async restore() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const files = await readdir(this.directory);
    for (const file of files) {
      const path = resolve(this.directory, file);
      const info = await stat(path).catch(() => undefined);
      if (!info) continue; // a write in flight renamed its temporary file away
      if (Date.now() - info.mtimeMs > RETENTION_MS) { await rm(path, { force: true }); continue; }
      if (/^shared-[a-f0-9]{64}\.json$/.test(file) && files.includes(file.replace(/\.json$/, ".bin"))) this.uploaded.add(file.slice(7, -5));
      if (!file.startsWith("job-") || !file.endsWith(".json")) continue;
      try {
        const job = JSON.parse(await readFile(path, "utf8")) as Job;
        this.jobs.set(job.id, job);
        const machine = job.workerId || (forPhonon(job.requests) ? PHONON_WORKER : undefined);
        if (job.state === "running" && machine && !this.discovery.workers.some((worker) => worker.id === machine)) {
          job.state = "error";
          job.error = "The preparation machine is no longer configured. Prepare this reading again.";
          await this.persist(job);
        }
      } catch { /* ignore an incomplete file */ }
    }
    this.schedule();
  }

  private persist(job: Job) {
    const data = JSON.stringify(job);
    const write = (this.writes.get(job.id) || Promise.resolve()).catch(() => {}).then(() => writePrivate(resolve(this.directory, `job-${job.id}.json`), data));
    this.writes.set(job.id, write);
    void write.finally(() => { if (this.writes.get(job.id) === write) this.writes.delete(job.id); }).catch(() => {});
    return write;
  }
  private status(job: Job): PreparationStatus {
    const worker = this.discovery.workers.find((worker) => worker.id === job.workerId);
    const queued = job.state === "running" && !this.active.has(job.id);
    // A reading kept on its original machine, a Phonon reading, or one only the Mac has
    // the voice for, waits for that machine even when another one is free.
    const reserved = worker || this.discovery.only(job.requests);
    const waitingFor = !queued ? undefined : reserved
      ? reserved.name : this.overflow.get(job.id) === false ? this.discovery.workers[0].name : undefined;
    return { id: job.id, state: job.state, done: job.done, total: job.total, queued,
      ...(waitingFor ? { waitingFor } : {}),
      ...(queued ? this.place(job) : {}),
      ...(worker && (job.state !== "running" || this.active.has(job.id)) ? { worker: worker.name } : {}),
      ...(this.held.has(job.id) ? { held: true } : {}),
      ...(job.error ? { error: job.error } : {}) };
  }

  /** Readings a machine is preparing, highest ranked first. */
  private on(worker: PreparationWorker) {
    return [...this.active].filter(([, other]) => other.id === worker.id).flatMap(([id]) => this.jobs.get(id) || []).sort(inOrder);
  }

  private full(worker: PreparationWorker) {
    return this.on(worker).length >= worker.slots;
  }

  private waiting() {
    return [...this.jobs.values()].filter((job) => job.state === "running" && !this.active.has(job.id));
  }

  /** The machine a waiting reading goes to: the one holding its audio, Phonon's, or the
   * primary, which takes new readings whenever it is free. */
  private machineFor(job: Job) {
    return job.workerId || this.discovery.only(job.requests)?.id || this.discovery.workers[0].id;
  }

  /** Where a waiting reading stands among the others that could take its machine. */
  private place(job: Job): Pick<PreparationStatus, "ahead" | "prioritized" | "busy"> {
    // Readings submitted in the same millisecond keep the order they were stored in, as assignment does.
    const waiting = this.waiting().sort(inOrder);
    const ahead = waiting.slice(0, waiting.indexOf(job)).filter((other) => forPhonon(other.requests) === forPhonon(job.requests)
      && (!other.workerId || !job.workerId || other.workerId === job.workerId)).length;
    const machine = this.discovery.workers.find((worker) => worker.id === this.machineFor(job));
    return { ahead, ...(job.priority ? { prioritized: true } : {}), ...(machine && this.full(machine) ? { busy: true } : {}) };
  }

  /** A reading asked to start now takes a free slot, or else the slot of the lowest-ranked
   * reading on its machine once that one's passage in hand is finished. */
  private outranked(job: Job, worker: PreparationWorker) {
    const here = this.on(worker);
    if (here.length < worker.slots || here.at(-1) !== job) return false;
    return this.waiting().some((other) => other.urgent && (other.priority || 0) > (job.priority || 0) && this.machineFor(other) === worker.id);
  }

  private notify(job: Job) {
    for (const resolve of this.changes.get(job.id) || []) resolve();
    this.changes.delete(job.id);
  }

  private wait(job: Job, milliseconds?: number) {
    return new Promise<void>((resolve) => {
      const waiters = this.changes.get(job.id) || new Set();
      const finish = () => {
        clearTimeout(timer);
        waiters.delete(finish);
        if (!waiters.size) this.changes.delete(job.id);
        resolve();
      };
      const timer = milliseconds === undefined ? undefined : setTimeout(finish, milliseconds);
      waiters.add(finish);
      this.changes.set(job.id, waiters);
    });
  }

  private schedule() {
    // Discovery on a disconnected secondary must never stall the primary, so the
    // primary only reads answers that have already arrived.
    const secondary = this.discovery.workers.find((worker) => worker.id === "secondary");
    for (const job of this.jobs.values()) {
      if (!secondary || job.state !== "running" || job.workerId || this.active.has(job.id) || this.discovery.only(job.requests)) continue;
      void this.discovery.supports(secondary, job.requests).then((supported) => { this.overflow.set(job.id, supported); });
    }
    for (const worker of this.discovery.workers) {
      const pending = (this.scheduling.get(worker.id) || Promise.resolve())
        .then(() => this.assign(worker)).finally(() => this.retryDiscovery());
      this.scheduling.set(worker.id, pending);
    }
  }

  private async assign(worker: PreparationWorker) {
    if (this.full(worker)) return;
    const pending = [...this.jobs.values()].filter((job) => job.state === "running" && !this.active.has(job.id))
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    // The Mac takes the oldest reading only it can prepare before ones the secondary
    // can take while the Mac is busy. Unknown support keeps arrival order.
    const overflow = worker.id === "secondary";
    if (worker.id === "primary") pending.sort((a, b) => Number(this.overflow.get(a.id) !== false) - Number(this.overflow.get(b.id) !== false));
    // A reading a reader moved up goes before all of that.
    pending.sort((a, b) => (b.priority || 0) - (a.priority || 0));
    for (const job of pending) {
      // Keep partial audio on its original machine after a web restart.
      if (job.workerId && job.workerId !== worker.id) continue;
      // Phonon readings wait for the Phonon server, which takes nothing else.
      if (forPhonon(job.requests) !== (worker.id === PHONON_WORKER)) continue;
      // New readings belong to the primary whenever it is free. The secondary
      // is overflow capacity; discovery completion order must not decide priority.
      if (overflow && !job.workerId && !this.primaryBusy()) return;
      const supported = await this.discovery.supports(worker, job.requests);
      if (overflow && !job.workerId) this.overflow.set(job.id, supported);
      // A reading this machine cannot take must not keep pausing the ones it can.
      if (!supported) { if (this.machineFor(job) === worker.id) job.urgent = undefined; continue; }
      if (job.state !== "running" || this.active.has(job.id)) continue;
      // The primary may have finished while secondary discovery was in flight.
      if (overflow && !job.workerId && !this.primaryBusy()) return;
      job.workerId = worker.id;
      this.active.set(job.id, worker);
      this.notify(job);
      void this.persist(job).then(() => this.run(job, worker)).catch(async (error) => {
        if (job.state !== "cancelled") { job.state = "error"; job.error = (error as Error).message; }
        await this.persist(job).catch(() => {});
      }).finally(() => {
        this.active.delete(job.id);
        this.notify(job);
        this.schedule();
      });
      if (this.full(worker)) break;
    }
  }

  private primaryBusy() {
    return [...this.active.values()].some((worker) => worker.id === "primary");
  }

  private retryDiscovery() {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    // A restored secondary job can outlive a temporary outage, even when the
    // primary has no work whose completion could wake the scheduler.
    const idle = this.discovery.workers.filter((worker) => !this.full(worker));
    // An idle Phonon server is no reason to keep asking on behalf of a VoiceStudio reading, or the reverse.
    if ([...this.jobs.values()].some((job) => job.state === "running" && !this.active.has(job.id)
      && idle.some((worker) => forPhonon(job.requests) === (worker.id === PHONON_WORKER)))) {
      this.retryTimer = setTimeout(() => this.schedule(), 5000);
      this.retryTimer.unref();
    }
  }

  async submit(raw: unknown): Promise<PreparationStatus> {
    await this.ready;
    const { requests, start } = (raw || {}) as { requests?: PreparationRequest[]; start?: number };
    if (!Array.isArray(requests) || !requests.length || requests.length > 5000 || !Number.isInteger(start) || start! < 0 || start! >= requests.length) {
      throw new HttpError(400, "Invalid audio preparation request.");
    }
    for (const item of requests) {
      if (!item || typeof item.text !== "string" || !item.text.trim() || item.text.length > 20000
        || typeof item.voice !== "string" || !item.voice || item.voice.length > 200
        || typeof item.engine !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(item.engine)
        || ["openai", "fish", "local"].includes(item.engine)
        || typeof item.key !== "string" || item.key.length > 500
        || (item.profile !== undefined && typeof item.profile !== "boolean")
        || (item.cached !== undefined && typeof item.cached !== "boolean")
        || !["openai", "readaloud"].includes(item.protocol)) {
        throw new HttpError(400, "Preparation supports VoiceStudio and Phonon voices only.");
      }
    }
    // A reading has one voice, so one machine. Phonon voices are presets on its own server.
    const phonon = requests.filter((item) => item.engine === PHONON_ENGINE);
    if (phonon.length && (phonon.length !== requests.length || phonon.some((item) => item.profile || item.protocol !== "openai"))) {
      throw new HttpError(400, "Invalid audio preparation request.");
    }
    if (phonon.length && !this.discovery.only(requests)) throw new HttpError(400, "No Phonon server is configured for audio preparation.");
    const fingerprint = signature(requests);
    const existing = [...this.jobs.values()].find((job) => job.state === "running" && signature(job.requests) === fingerprint);
    if (existing) return this.status(existing);
    if ([...this.jobs.values()].filter((job) => job.state === "running").length >= 20) throw new HttpError(429, "Too many audio preparations. Try again later.");
    const job: Job = { id: randomUUID(), requests, start: start!, completed: [], done: 0, total: requests.length, state: "running", createdAt: Date.now() };
    this.jobs.set(job.id, job);
    try { await this.persist(job); }
    catch (error) { this.jobs.delete(job.id); throw error; }
    this.schedule();
    return this.status(job);
  }

  async get(id: string): Promise<PreparationStatus> { return this.status(await this.job(id)); }
  async list(): Promise<{ jobs: SharedPreparation[] }> {
    await this.ready;
    return { jobs: [...this.jobs.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((job) => ({
      ...this.status(job), keys: job.requests.map((item) => item.key),
      available: job.requests.flatMap((request, index) => (this.uploaded.has(digest(request.key)) || (!request.cached && job.completed.includes(index))) ? [index] : []),
      deviceOnly: job.requests.flatMap((request, index) => request.cached && !this.uploaded.has(digest(request.key)) ? [index] : []),
      voice: job.requests[0].voice, engine: job.requests[0].engine, profile: job.requests[0].profile,
      createdAt: job.createdAt || 0,
    })) };
  }
  private async job(id: string) {
    await this.ready;
    const job = this.jobs.get(id);
    if (!job) throw new HttpError(404, "Audio preparation expired. Please prepare it again.", EXPIRED_PREPARATION);
    return job;
  }
  async cancel(id: string) {
    const job = await this.job(id);
    if (job.state === "running") {
      job.state = "cancelled";
      this.notify(job);
      await this.persist(job);
      this.schedule();
    }
    return this.status(job);
  }

  /** Move a waiting reading to the front of its queue. With `now`, the reading its machine
   * is preparing stops after the passage in hand and resumes once this one is done. */
  async prioritize(id: string, now = false) {
    const job = await this.job(id);
    if (job.state === "running" && !this.active.has(job.id)) {
      job.priority = Math.max(Date.now(), ...[...this.jobs.values()].map((other) => (other.priority || 0) + 1));
      job.urgent = now || undefined;
      await this.persist(job);
      this.schedule();
    }
    return this.status(job);
  }

  private async run(job: Job, worker: PreparationWorker) {
    try {
      for (let k = 0; k < job.total; k++) {
        if (job.state !== "running") return;
        // Still running, so it rejoins the queue with its finished passages kept.
        if (this.outranked(job, worker)) return;
        const index = (job.start + k) % job.total;
        if (job.completed.includes(index)) continue;
        let refusals = 0;
        for (let attempt = 0; ; attempt++) {
          try {
            if (!job.requests[index].cached) {
              // Someone listening or previewing on this machine comes first: the
              // speech server refuses a third concurrent request, and switching
              // engines mid-stream would evict theirs from memory.
              await this.activity.idle(worker.target);
              if (!await this.room(job, worker)) return;
              await this.audioFor(job.requests[index], () => job.state === "running", worker);
            }
            break;
          } catch (error) {
            if (job.state !== "running") return;
            // A restarting speech server must not turn durable work into a
            // terminal error. Keep this passage pending until it comes back.
            const restarting = error instanceof TypeError || error instanceof RetryableError || (error as Error)?.name === "TimeoutError";
            // Nor must one refusal partway through: a speech server whose own storage
            // hiccups rejects a single request for a voice it rendered a second earlier.
            // A reading refused from its first passage still fails at once.
            const rendered = job.requests.some((request, done) => !request.cached && job.completed.includes(done));
            if (!restarting && (!rendered || refusals++ >= REFUSAL_RETRIES)) throw error;
            await this.wait(job, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)));
            if (job.state !== "running") return;
          }
        }
        job.completed.push(index);
        job.done = job.completed.length;
        await this.persist(job);
      }
      if (job.state === "running") job.state = "done";
      await this.persist(job);
    } catch (error) {
      if (job.state === "cancelled") return;
      job.state = "error";
      job.error = (error as Error).message;
      await this.persist(job).catch(() => {});
    }
  }

  async audio(id: string, index: number): Promise<Audio> {
    const job = await this.job(id);
    if (!Number.isInteger(index) || index < 0 || index >= job.total) throw new HttpError(404, "Passage not found.");
    const uploaded = digest(job.requests[index].key);
    if (this.uploaded.has(uploaded)) {
      try {
        const metadata = JSON.parse(await readFile(resolve(this.directory, `shared-${uploaded}.json`), "utf8"));
        return { ...metadata, body: await readFile(resolve(this.directory, `shared-${uploaded}.bin`)) };
      } catch { this.uploaded.delete(uploaded); }
    }
    if (job.requests[index].cached) throw new HttpError(410, "This passage was already cached on the device.");
    // Playback can observe queued work, but cannot bypass the reading's machine
    // reservation by starting a second voice on an occupied worker.
    // Phonon has a separate live speech route. A queued reading may be hours from
    // its turn: check for an existing clip, then let the player use that route.
    if (job.requests[index].engine !== PHONON_ENGINE) {
      while (job.state === "running" && !this.active.has(job.id) && !job.completed.includes(index)) await this.wait(job);
    }
    // Only read completed or in-flight work; playback never starts a cancelled job.
    if (job.state === "error" && !job.completed.includes(index)) throw new HttpError(410, "This passage was not prepared. Retry speech generation.");
    const worker = this.discovery.workers.find((worker) => worker.id === job.workerId) || this.discovery.only(job.requests) || this.discovery.workers[0];
    return this.audioFor(job.requests[index], () => job.state === "running" && this.active.has(job.id), worker);
  }

  /** Only serve finished readings here. A device download must never start synthesis. */
  async audioBatch(id: string, indices: number[]) {
    const job = await this.job(id);
    if (job.state !== "done") throw new HttpError(409, "This reading is not finished.");
    if (!indices.length || indices.length > PREPARED_BATCH_SIZE || indices.some(i => !Number.isInteger(i) || i < 0 || i >= job.total)) {
      throw new HttpError(400, "Invalid passage indices.");
    }
    const form = new FormData();
    const manifest: PreparedBatchManifest = { count: 0, clips: [] };
    let bytes = 0;
    for (const index of indices) {
      try {
        const { body, type, duration, words, voiced } = await this.audio(id, index);
        if (bytes && bytes + body.length > 4 * 1024 * 1024) break;
        form.append(String(index), new Blob([new Uint8Array(body)], { type }), "audio");
        manifest.clips.push({ index, key: job.requests[index].key, duration, words, voiced });
        bytes += body.length;
      } catch (error) {
        if (!(error instanceof HttpError && error.status === 410)) throw error;
      }
      manifest.count++;
    }
    form.set("manifest", JSON.stringify(manifest));
    return new Response(form);
  }

  /** Adopt an existing device clip; this never starts synthesis or changes job assignments. */
  async publish(id: string, index: number, audio: Audio) {
    const job = await this.job(id);
    if (!Number.isInteger(index) || index < 0 || index >= job.total) throw new HttpError(404, "Passage not found.");
    if (!audio.body.length || audio.body.length > 32 * 1024 * 1024) throw new HttpError(413, "Audio clip must be between 1 byte and 32 MB.");
    if (!audio.type.startsWith("audio/") && audio.type !== "application/octet-stream") throw new HttpError(415, "Expected an audio clip.");
    const key = digest(job.requests[index].key);
    const writeKey = `shared:${key}`;
    const write = (this.writes.get(writeKey) || Promise.resolve()).catch(() => {}).then(async () => {
      if (this.uploaded.has(key)) return;
      const { body, ...metadata } = audio;
      await writePrivate(resolve(this.directory, `shared-${key}.bin`), body);
      await writePrivate(resolve(this.directory, `shared-${key}.json`), JSON.stringify(metadata));
      this.uploaded.add(key);
    });
    this.writes.set(writeKey, write);
    try { await write; }
    finally { if (this.writes.get(writeKey) === write) this.writes.delete(writeKey); }
    return { shared: true };
  }

  private audioFor(item: PreparationRequest, allowed: () => boolean, worker: PreparationWorker): Promise<Audio> {
    const key = digest([worker.target, item.protocol, item.engine, item.voice, !!item.profile, item.text]);
    const existing = this.inflight.get(key);
    if (existing) {
      existing.consumers.add(allowed);
      return existing.promise;
    }
    const consumers = new Set([allowed]);
    const run = async () => {
      try {
        const metadata = JSON.parse(await readFile(resolve(this.directory, `${key}.json`), "utf8")) as Omit<Audio, "body">;
        return { ...metadata, body: await readFile(resolve(this.directory, `${key}.bin`)) };
      } catch { /* not cached */ }
      // Cache hits must never wait behind slow inference for another voice.
      // Only misses take one of the machine's slots, one passage per job at a time.
      const checkReservation = () => {
        if (![...consumers].some((isAllowed) => isAllowed())) throw new HttpError(410, "Passage unavailable: audio preparation is queued, cancelled or expired.");
      };
      checkReservation();
      const generate = async () => {
        checkReservation();
        // A garbled take (see src/engine/voicing.ts) is asked for again; the best take is kept.
        let best: { body: Buffer; metadata: Omit<Audio, "body">; voiced?: number } | undefined;
        // Opus in WebM takes about 40% less space than MP3 for the same speech. The
        // legacy contract stays MP3.
        let format: SpeechFormat = item.protocol === "readaloud" ? "mp3" : "opus";
        for (let take = 0; ; take++) {
          const response = await this.synthesize(item, worker, format);
          let body = Buffer.from(await response.arrayBuffer());
          let type = response.headers.get("content-type") || "audio/mpeg";
          if (!body.length || (!type.startsWith("audio/") && type !== "application/octet-stream" && !(item.protocol === "readaloud" && type.includes("json")))) {
            throw new HttpError(502, "The speech server returned no playable audio.");
          }
          // An Ogg file that can't be read is asked for again as MP3; other audio is kept as it came.
          if (format === "opus" && isOggOpus(type, body)) {
            const webm = oggToWebm(body);
            if (!webm) { format = "mp3"; take--; continue; }
            body = Buffer.from(webm);
            type = "audio/webm";
          }
          const voiced = type.includes("mpeg") ? await mp3VoicedShare(body) : type.includes("webm") ? await opusVoicedShare(body, this.ffmpeg) : undefined;
          const metadata = { type, voiced, duration: response.headers.get("x-duration") || undefined, words: response.headers.get("x-word-timings") || undefined };
          if (!best || (voiced ?? 1) > (best.voiced ?? 1)) best = { body, metadata, voiced };
          if (voiced === undefined || voiced >= GARBLED_BELOW || take >= GARBLED_RETRIES) break;
          console.warn(`Prepared speech came back garbled (voiced ${voiced.toFixed(2)}); asking again: ${item.text.slice(0, 60)}`);
        }
        const { body, metadata } = best;
        await writePrivate(resolve(this.directory, `${key}.bin`), body);
        await writePrivate(resolve(this.directory, `${key}.json`), JSON.stringify(metadata));
        return { body, ...metadata };
      };
      const release = await this.turn(worker);
      try { return await generate(); }
      finally { release(); }
    };
    const pending = run();
    this.inflight.set(key, { promise: pending, consumers });
    void pending.finally(() => this.inflight.delete(key)).catch(() => {});
    return pending;
  }

  /** Waits for one of the machine's slots; call the returned function once to give it back. */
  private async turn(worker: PreparationWorker): Promise<() => void> {
    while ((this.generating.get(worker.id) || 0) >= worker.slots) {
      await new Promise<void>((resolve) => {
        const waiters = this.turns.get(worker.id) || new Set();
        waiters.add(resolve);
        this.turns.set(worker.id, waiters);
      });
    }
    this.generating.set(worker.id, (this.generating.get(worker.id) || 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.generating.set(worker.id, (this.generating.get(worker.id) || 1) - 1);
      const waiters = this.turns.get(worker.id);
      this.turns.delete(worker.id);
      for (const wake of waiters || []) wake();
    };
  }

  /** On a machine sharing this computer, waits while other programs need its CPU: the
   * highest-ranked readings keep the slots pressure allows and the rest are held. False once
   * the reading stops running or gives way to one asked to start now. */
  private async room(job: Job, worker: PreparationWorker) {
    if (!worker.local) return job.state === "running";
    for (;;) {
      if (job.state !== "running" || this.outranked(job, worker)) break;
      const allowed = await this.pressure.allowed(worker.slots);
      if (job.state !== "running") break;
      if (this.on(worker).indexOf(job) < allowed) {
        if (this.held.delete(job.id)) this.notify(job);
        return true;
      }
      if (!this.held.has(job.id)) { this.held.add(job.id); this.notify(job); }
      await this.wait(job, this.pressure.retryMs);
    }
    if (this.held.delete(job.id)) this.notify(job);
    return false;
  }

  private async upstream(worker: PreparationWorker, path: string, body?: unknown): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(`${worker.target}${path}`, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", ...(worker.key ? { Authorization: `Bearer ${worker.key}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(1_800_000),
      });
      if (response.status === 429 && attempt < 4) {
        const delay = Math.min(30000, Number(response.headers.get("retry-after")) * 1000 || 400 * 2 ** attempt);
        await response.body?.cancel();
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { detail?: string | { message?: string }; error?: { message?: string } } | null;
        const message = (typeof data?.detail === "string" ? data.detail : data?.detail?.message) || data?.error?.message || `Speech generation failed (HTTP ${response.status}).`;
        if (response.status === 408 || response.status === 429 || response.status >= 500) throw new RetryableError(message);
        throw new HttpError(502, message);
      }
      return response;
    }
  }

  private async synthesize(item: PreparationRequest, worker: PreparationWorker, format: SpeechFormat) {
    if (worker.id === PHONON_WORKER) {
      // The device's voice id is `phonon:<name>`; the server knows the bare name.
      return this.upstream(worker, "/v1/audio/speech", { model: this.phononModel, input: item.text, voice: item.voice.replace(/^phonon:/, ""), response_format: format });
    }
    if (item.protocol === "readaloud") return this.upstream(worker, "/tts", { text: item.text, voice: item.voice, provider: item.engine, format: "mp3" });
    if (item.profile) {
      const response = await this.upstream(worker, "/engines");
      const capabilities = await response.json() as { tts: { active: string; backends: { id: string; supports_cloning?: boolean }[] } };
      if (capabilities.tts.active !== item.engine || !capabilities.tts.backends.find((b) => b.id === item.engine)?.supports_cloning) {
        throw new HttpError(409, "The VoiceStudio cloning engine changed. Refresh Voices before preparing this saved voice.");
      }
    }
    return this.upstream(worker, "/v1/audio/speech", {
      model: item.profile || ALIAS.test(item.voice) ? "tts-1" : item.engine,
      input: item.text, voice: item.voice, response_format: format, speed: 1,
      ...(["omnivoice", "omnivoice-subprocess"].includes(item.engine) ? { num_step: 16 } : {}),
    });
  }
}

const send = (res: ServerResponse, status: number, data: unknown) => sendJson(res.req, res, status, data);
async function body(req: IncomingMessage) {
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 5 * 1024 * 1024) throw new HttpError(413, "This document is too large to prepare.");
    chunks.push(Buffer.from(chunk));
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new HttpError(400, "Invalid JSON."); }
}

export function audioPreparation(env: Record<string, string>, activity?: SpeechActivity): Plugin {
  let service: PreparationService;
  const middleware: Connect.NextHandleFunction = (req, res) => {
    void (async () => {
      try {
        if (req.headers["sec-fetch-site"] === "cross-site" || (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)) {
          throw new HttpError(403, "Use the app to prepare audio.");
        }
        const path = new URL(req.url || "/", "http://localhost").pathname;
        // Every open app polls this list; an unchanged list answers 304 with no body.
        if (req.method === "GET" && path === "/") return sendJson(req, res, 200, await service.list(), { etag: true });
        if (req.method === "POST" && path === "/") return send(res, 202, await service.submit(await body(req)));
        const batch = /^\/([a-f0-9-]{36})\/audio$/.exec(path);
        if (batch && req.method === "POST") {
          const indices: unknown = await body(req);
          if (!Array.isArray(indices)) throw new HttpError(400, "Expected passage indices.");
          const response = await service.audioBatch(batch[1], indices);
          const bytes = Buffer.from(await response.arrayBuffer());
          res.writeHead(200, { "content-type": response.headers.get("content-type")!, "cache-control": "no-store", "content-length": bytes.length });
          return res.end(bytes);
        }
        const match = /^\/([a-f0-9-]{36})(?:\/audio\/(\d+)|\/(priority))?$/.exec(path);
        if (!match) throw new HttpError(404, "Not found.");
        if (match[3]) {
          if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
          return send(res, 200, await service.prioritize(match[1], (await body(req))?.now === true));
        }
        if (req.method === "PUT" && match[2] !== undefined) {
          const chunks: Buffer[] = [];
          let bytes = 0;
          for await (const chunk of req) {
            bytes += chunk.length;
            if (bytes > 32 * 1024 * 1024) throw new HttpError(413, "Audio clip exceeds 32 MB.");
            chunks.push(Buffer.from(chunk));
          }
          const duration = req.headers["x-duration"];
          const words = req.headers["x-word-timings"];
          return send(res, 200, await service.publish(match[1], Number(match[2]), {
            body: Buffer.concat(chunks), type: req.headers["content-type"] || "application/octet-stream",
            ...(typeof duration === "string" && Number.isFinite(Number(duration)) && Number(duration) > 0 ? { duration } : {}),
            ...(typeof words === "string" ? { words } : {}),
          }));
        }
        if (req.method === "GET" && match[2] !== undefined) {
          const audio = await service.audio(match[1], Number(match[2]));
          res.writeHead(200, { "content-type": audio.type, "cache-control": "no-store", ...(audio.voiced !== undefined ? { "x-voiced": String(audio.voiced) } : {}), ...(audio.duration ? { "x-duration": audio.duration } : {}), ...(audio.words ? { "x-word-timings": audio.words } : {}) });
          return res.end(audio.body);
        }
        if (req.method === "GET") return send(res, 200, await service.get(match[1]));
        if (req.method === "DELETE" && !match[2]) return send(res, 200, await service.cancel(match[1]));
        throw new HttpError(405, "Method not allowed.");
      } catch (error) {
        if (!res.headersSent) send(res, error instanceof HttpError ? error.status : 500, { error: (error as Error).message, code: error instanceof HttpError ? error.code : undefined });
      }
    })();
  };
  const mount = (server: { middlewares: Connect.Server }) => {
    service ??= new PreparationService(env, undefined, activity);
    server.middlewares.use("/api/preparations", middleware);
  };
  return { name: "readaloud:audio-preparation", configureServer: mount, configurePreviewServer: mount };
}
