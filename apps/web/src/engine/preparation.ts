import { request, type RequestOptions } from "@readaloud/practice/request";
import { EXPIRED_PREPARATION, type PreparedBatchManifest, type PreparedClip } from "../lib/preparedBatch";
import { hash } from "../lib/hash";
import { audioCache } from "../lib/db";

export interface PreparationRequest {
  key: string;
  text: string;
  voice: string;
  engine: string;
  profile?: boolean;
  protocol: "openai" | "readaloud";
  /** Already available in this browser; it needs no server generation. */
  cached?: boolean;
}
export interface PreparationStatus {
  id: string;
  state: "running" | "done" | "cancelled" | "error";
  done: number;
  total: number;
  error?: string;
  queued?: boolean;
  worker?: string;
  /** The only machine a queued reading can run on, when the other can't take it. */
  waitingFor?: string;
  /** The app's own server is not answering; the request is being retried. */
  unreachable?: boolean;
  /** Waiting readings that will be prepared before this one. */
  ahead?: number;
  /** A reader moved it to the front of the queue. */
  prioritized?: boolean;
  /** Its machine is preparing other readings in all its slots. */
  busy?: boolean;
  /** Its machine shares the server's computer, which other programs are keeping busy; it resumes once they ease off. */
  held?: boolean;
  /** The reading is on its way to the server, which has not accepted it yet. */
  submitting?: boolean;
}
export interface SharedPreparation extends PreparationStatus {
  keys: string[];
  /** Indices actually rendered on the server; device-only cache hits are excluded. */
  available: number[];
  deviceOnly?: number[];
  voice: string;
  engine: string;
  profile?: boolean;
  createdAt: number;
}
let shared: SharedPreparation[] = [];
let sharing = 0;
export const sharedAudioRemaining = () => sharing;
/** The last list the server sent and its tag; an unchanged list then comes back as 304 with no body. */
let catalogue: { tag: string; jobs: SharedPreparation[] } | undefined;
async function fetchCatalogue(): Promise<SharedPreparation[]> {
  const response = await request(BASE, {
    cache: "no-store", timeoutMs: STATUS_TIMEOUT_MS,
    ...(catalogue ? { headers: { "if-none-match": catalogue.tag } } : {}),
  });
  if (response.status === 304 && catalogue) return catalogue.jobs;
  const result = await answer<{ jobs: SharedPreparation[] }>(response);
  if (!Array.isArray(result.jobs)) throw new Error("Server audio status is unavailable.");
  const tag = response.headers.get("etag");
  catalogue = tag ? { tag, jobs: result.jobs } : undefined;
  return result.jobs;
}
export async function refreshPreparationCatalog(): Promise<SharedPreparation[]> {
  shared = await fetchCatalogue();
  const local = new Set(await audioCache.keys().catch(() => []));
  const uploads = new Map<string, { id: string; index: number }>();
  for (const job of shared) for (const index of job.deviceOnly || []) {
    const key = job.keys[index];
    if (local.has(key) && !uploads.has(key)) uploads.set(key, { id: job.id, index });
  }
  sharing = uploads.size;
  let sent = 0;
  // Share a small batch of existing clips each poll, keeping mobile memory/network bounded.
  for (const [key, target] of [...uploads].slice(0, 8)) {
    const clip = await audioCache.get(key);
    if (!clip) continue;
    const response = await request(`${BASE}/${target.id}/audio/${target.index}`, {
      method: "PUT", headers: { "content-type": clip.mime, "x-duration": String(clip.duration), ...(clip.words ? { "x-word-timings": JSON.stringify(clip.words) } : {}) },
      body: clip.blob, timeoutMs: CLIP_TIMEOUT_MS,
    });
    if (!response.ok) throw new Error("Could not share saved audio. It remains on this device; sync will retry.");
    sent++;
  }
  if (sent) {
    shared = await fetchCatalogue();
    sharing = Math.max(0, sharing - sent);
  }
  return shared;
}
/** Move a waiting server reading to the front of its queue; `now` also pauses the reading its machine is on. */
export function prioritizePreparation(id: string, now = false): Promise<PreparationStatus> {
  return json<PreparationStatus>(`/${id}/priority`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ now }), timeoutMs: STATUS_TIMEOUT_MS,
  });
}
export function serverPreparedKeys(): string[] {
  const remote = shared.flatMap((job) => job.available.map((index) => job.keys[index]));
  // A reading this device just finished is prepared even before the next catalogue refresh.
  const local = saved().flatMap((job) => job.ready ?? []);
  return [...new Set([...remote, ...local])];
}
const matches = (job: SharedPreparation, requests: PreparationRequest[]) => job.keys.length === requests.length && job.keys.every((key, i) => key === requests[i].key);
interface SavedPreparation {
  id: string;
  signature: string;
  keys: string[];
  active: boolean;
  /** Passage keys the server kept, once the job finished. Cached-on-device passages are left out. */
  ready?: string[];
}
type PreparationProgress = (done: number, total: number, status?: PreparationStatus) => void;
interface PreparationObserver { signal?: AbortSignal; progress?: PreparationProgress }
interface PreparationSession {
  entry: Promise<SavedPreparation>;
  observers: Set<PreparationObserver>;
  cancelled: boolean;
  controller: AbortController;
  /** What a reader sees until the server has accepted the reading. */
  submitting?: PreparationStatus;
}
/** Retrying is silent by design, but a reader watching "0 of 55" should know nothing is arriving. */
const waiting = (id: string, done: number, total: number): PreparationStatus => ({ id, state: "running", done, total, unreachable: true });
/** Nothing is queued anywhere until the server answers, so a reading is not "waiting for a machine" yet. */
const sending = (total: number): PreparationStatus => ({ id: "", state: "running", done: 0, total, submitting: true });
const sessions = new Map<string, PreparationSession>();
class PreparationHttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export class ExpiredPreparation extends Error {}
export const isTransientPreparationError = (error: unknown) => error instanceof TypeError || ["AbortError", "TimeoutError"].includes((error as Error)?.name)
  || (error instanceof PreparationHttpError && (error.status === 408 || error.status === 429 || error.status >= 500));
const STORAGE = "readaloud:preparations";
const BASE = "/api/preparations";
// Retain the mapping even when browser storage is unavailable.
let memory: SavedPreparation[] = [];
function saved(): SavedPreparation[] {
  try { memory = JSON.parse(localStorage.getItem(STORAGE) || "[]"); } catch { /* private mode */ }
  return memory;
}
function save(entries: SavedPreparation[]) {
  // A long-running reading must retain its audio mapping even when many shorter
  // concurrent readings finish before it does.
  memory = entries.filter((entry, index) => entry.active || index >= entries.length - 20);
  try { localStorage.setItem(STORAGE, JSON.stringify(memory)); } catch { /* private mode */ }
}
function forgetExpiredJob(id: string) {
  save(saved().filter(job => job.id !== id));
  shared = shared.filter(job => job.id !== id);
  if (catalogue) catalogue = { ...catalogue, jobs: catalogue.jobs.filter(job => job.id !== id) };
}

const signature = (requests: PreparationRequest[]) => hash(JSON.stringify(requests.map(({ cached: _, ...request }) => request)));

export function hasActivePreparation(requests: PreparationRequest[]): boolean {
  return saved().some((job) => job.signature === signature(requests) && job.active)
    || shared.some((job) => job.state === "running" && matches(job, requests));
}

// A request on a stalled connection (a phone whose tunnel dropped) can hang for minutes
// without failing. Give up instead, so the reader is told and the request is retried.
const STATUS_TIMEOUT_MS = 10_000;
const SUBMIT_TIMEOUT_MS = 20_000;
/** A prepared clip is a few hundred KB at most. */
const CLIP_TIMEOUT_MS = 30_000;
/** A submission carries the whole reading's text; allow a slow uplink 10 KB a second. */
const submitTimeout = (body: string) => Math.max(SUBMIT_TIMEOUT_MS, body.length / 10);

/** The body is read inside the time limit too. */
async function json<T>(path: string, init: RequestOptions): Promise<T> {
  return answer<T>(await request(`${BASE}${path}`, init));
}

async function preparationError(response: Response) {
  const detail = await response.json().catch(() => null) as { code?: string; error?: string } | null;
  if (response.status === 404 && detail?.code === EXPIRED_PREPARATION) return new ExpiredPreparation(detail.error);
  return new PreparationHttpError(response.status, detail?.error || `Audio preparation failed (HTTP ${response.status}).`);
}

async function answer<T>(response: Response): Promise<T> {
  if (!response.ok) throw await preparationError(response);
  return response.json() as Promise<T>;
}

function delay(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = () => { signal?.removeEventListener("abort", abort); resolve(); };
    const timer = setTimeout(finish, 1500);
    const abort = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); reject(signal?.reason); };
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

async function submit(requests: PreparationRequest[], start: number, fingerprint: string, signal: AbortSignal, report: (status: PreparationStatus) => void): Promise<SavedPreparation> {
  let entry = saved().find((job) => job.signature === fingerprint && job.active);
  if (!entry) {
    const existing = shared.find((job) => (job.state === "running" || job.available.length === job.total) && matches(job, requests));
    if (existing) {
      entry = { id: existing.id, signature: fingerprint, keys: existing.keys, active: existing.state === "running" };
      save([...saved().filter((job) => job.signature !== fingerprint), entry]);
    }
  }
  if (!entry) {
    // Do not abort the submission on Cancel: if Cancel races the response, obtain the job
    // id first so the server job can be cancelled explicitly. A submission that gets no
    // answer is given up and sent again; the server returns the reading it already has
    // for the same passages, so a late arrival is not prepared twice.
    const body = JSON.stringify({ requests, start });
    let status: PreparationStatus;
    report(sending(requests.length));
    for (;;) {
      signal?.throwIfAborted();
      try {
        status = await json<PreparationStatus>("", { method: "POST", headers: { "Content-Type": "application/json" }, body, timeoutMs: submitTimeout(body) });
        break;
      } catch (error) {
        signal?.throwIfAborted();
        if (!isTransientPreparationError(error)) throw error;
        report(waiting("", 0, requests.length));
        await delay(signal);
      }
    }
    entry = { id: status.id, signature: fingerprint, keys: requests.map((r) => r.key), active: true };
    save([...saved().filter((job) => job.signature !== fingerprint), entry]);
  }
  return entry;
}

/** Readings on their way to the server, by passage key. */
const submitting = new Map<string, Promise<void>>();
const SUBMISSION_WAIT_MS = 3000;
/**
 * Say that these passages are about to be submitted; call the result once the server has
 * the reading (or will not get it). Until then `preparedAudio` holds playback back briefly,
 * so it joins the server's work instead of asking the speech server for the same passage
 * at the same moment.
 */
export function announcePreparation(keys: string[]): () => void {
  let settle!: () => void;
  const pending = new Promise<void>((resolve) => { settle = resolve; });
  for (const key of keys) submitting.set(key, pending);
  return () => {
    for (const key of keys) if (submitting.get(key) === pending) submitting.delete(key);
    settle();
  };
}

/** Identical readings share a submission; polling only observes it. A reader
 * cancels server work only when no other reader still needs that job.
 * `submitted` is called once the server has the reading, or has refused it. */
export async function prepareAudio(requests: PreparationRequest[], start: number, progress?: PreparationProgress, signal?: AbortSignal, submitted?: () => void) {
  signal?.throwIfAborted();
  const fingerprint = signature(requests);
  let session = sessions.get(fingerprint);
  if (!session) {
    const controller = new AbortController();
    const observers = new Set<PreparationObserver>();
    const created: PreparationSession = { entry: undefined as never, observers, cancelled: false, controller };
    const report = (status: PreparationStatus) => {
      created.submitting = status;
      for (const other of observers) if (!other.signal?.aborted) other.progress?.(0, requests.length, status);
    };
    created.entry = submit(requests, start, fingerprint, controller.signal, report);
    session = created;
    sessions.set(fingerprint, session);
  }
  const observer = { signal, progress };
  session.observers.add(observer);
  // A reader who joins before the server has answered sees where the submission stands.
  if (session.submitting) progress?.(0, requests.length, session.submitting);
  let id: string | undefined;
  const cancel = () => {
    if (session.cancelled || [...session.observers].some((other) => !other.signal?.aborted)) return;
    session.controller.abort();
    if (!id) return;
    session.cancelled = true;
    if (sessions.get(fingerprint) === session) sessions.delete(fingerprint);
    save(saved().map((job) => job.id === id ? { ...job, active: false } : job));
    void request(`${BASE}/${id}`, { method: "DELETE", keepalive: true, timeoutMs: STATUS_TIMEOUT_MS }).catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    try { id = (await session.entry).id; }
    finally { session.submitting = undefined; submitted?.(); }
    if (signal?.aborted) { cancel(); signal.throwIfAborted(); }
    let done = 0, total = requests.length;
    for (;;) {
      let status: PreparationStatus;
      try {
        status = await json<PreparationStatus>(`/${id}`, { signal, timeoutMs: STATUS_TIMEOUT_MS });
      } catch (error) {
        signal?.throwIfAborted();
        // A suspended phone can lose its connection. The job remains on the
        // server; retry observing it when the browser has connectivity again.
        if (error instanceof ExpiredPreparation) {
          forgetExpiredJob(id);
          throw error;
        }
        if (!isTransientPreparationError(error)) {
          save(saved().map((job) => job.id === id ? { ...job, active: false } : job));
          throw error;
        }
        progress?.(done, total, waiting(id, done, total));
        await delay(signal);
        continue;
      }
      ({ done, total } = status);
      progress?.(status.done, status.total, status);
      if (status.state !== "running") {
        const ready = status.state === "done" ? requests.filter((item) => !item.cached).map((item) => item.key) : undefined;
        save(saved().map((job) => job.id === id ? { ...job, active: false, ...(ready ? { ready } : {}) } : job));
        if (status.state === "error") throw new Error(status.error || "Could not prepare audio. Please retry.");
        if (status.state === "cancelled") throw new Error("Audio preparation was cancelled.");
        return;
      }
      await delay(signal);
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    session.observers.delete(observer);
    if (!session.observers.size && sessions.get(fingerprint) === session) sessions.delete(fingerprint);
  }
}

function findPreparedClip(key: string) {
  // The same text can occur twice. Use the index the server actually has.
  for (const job of shared) {
    const index = job.available.find((i) => job.keys[i] === key);
    if (index !== undefined) return { id: job.id, index };
  }
  const running = shared.find((job) => job.state === "running" && job.keys.includes(key)
    && !(job.engine === "phonon" && job.queued));
  // Newly submitted readings can precede a catalogue poll. A locally saved job
  // already in the catalogue may be cancelled with only some of its clips ready.
  const entry = running ?? saved().slice().reverse().find((job) =>
    job.keys.includes(key) && !shared.some((known) => known.id === job.id));
  return entry && { id: entry.id, index: entry.keys.indexOf(key) };
}

/** Fetch a server-rendered clip before attempting another generation. */
export async function preparedAudio(key: string, signal?: AbortSignal): Promise<Response | null> {
  const pending = submitting.get(key);
  if (pending) {
    // A slow submission never holds playback for long: ordinary generation remains available.
    await new Promise<void>((resolve) => {
      const finish = () => { clearTimeout(timer); signal?.removeEventListener("abort", finish); resolve(); };
      const timer = setTimeout(finish, SUBMISSION_WAIT_MS);
      signal?.addEventListener("abort", finish, { once: true });
      void pending.then(finish);
    });
    signal?.throwIfAborted();
  }
  const clip = findPreparedClip(key);
  if (!clip) return null;
  // The clip is read whole inside the time limit, so a connection that stalled while the
  // phone was asleep fails and is retried instead of holding the reading forever.
  const response = await request(`${BASE}/${clip.id}/audio/${clip.index}`, { signal, timeoutMs: CLIP_TIMEOUT_MS });
  // The server cache may have expired. Ordinary generation remains available.
  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new PreparationHttpError(response.status, data?.error || "Could not fetch prepared audio.");
  }
  return new Response(await response.blob(), { status: response.status, headers: response.headers });
}

/** One round trip for a group of clips. Older servers only have the per-passage route. */
export async function preparedAudioBatch(id: string, indices: number[], signal: AbortSignal) {
  let form: FormData;
  try {
    const response = await request(`${BASE}/${id}/audio`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(indices), signal, timeoutMs: 120_000,
    });
    if (response.status === 404) {
      const error = await preparationError(response);
      if (error instanceof ExpiredPreparation) {
        forgetExpiredJob(id);
        throw error;
      }
      return null;
    }
    if ([400, 405, 409, 410].includes(response.status)) return null;
    if (!response.ok) throw new PreparationHttpError(response.status, `Could not download prepared audio (HTTP ${response.status}).`);
    if (!response.headers.get("content-type")?.startsWith("multipart/form-data")) return null;
    form = await response.formData();
  } catch (error) {
    signal.throwIfAborted();
    // A slow link may fit a single passage inside its deadline but never a 4 MB batch.
    if ((error as Error).name === "TimeoutError") return null;
    throw error;
  }
  const manifest: PreparedBatchManifest = JSON.parse(String(form.get("manifest")));
  if (!Number.isInteger(manifest.count) || manifest.count < 1 || manifest.count > indices.length) throw new Error("Incomplete audio batch.");
  const clips = new Map<string, PreparedClip>();
  for (const { index, key, duration, words, voiced } of manifest.clips) {
    const blob = form.get(String(index));
    if (!(blob instanceof Blob) || !blob.size) throw new Error("Missing audio in downloaded batch.");
    clips.set(key, { blob, duration, words, voiced });
  }
  return { count: manifest.count, clips };
}
