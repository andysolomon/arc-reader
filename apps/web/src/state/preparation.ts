import { request } from "@readaloud/practice/request";
import { prepareVisualDescriptions } from "../lib/visualDescriptions";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Voice } from "../data/voices";
import { JAMAICAN_PATOIS_VOICE_ID } from "../data/voices";
import { unavailableMessage } from "../engine/engine";
import { ExpiredPreparation, isTransientPreparationError, prioritizePreparation, refreshPreparationCatalog, sharedAudioRemaining } from "../engine/preparation";
import { baseFor, cacheKey, hasOwnServer, hasPreparationServer, prepareInBackground, preparesOnServer, savePreparedBatch, synthesize } from "../engine/providers";
import { ApiBusy, ApiUnreachable, LOCAL_ENGINE } from "../engine/types";
import { PREPARED_BATCH_SIZE } from "../lib/preparedBatch";
import { audioCache, docs } from "../lib/db";
import { keepStorage } from "../lib/storage";
import { prepareCodeSummaries } from "../lib/codeSummaries";
import { preparePatois } from "../lib/patois";
import { planPassages, segment } from "../lib/segment";
import { useSettings } from "./settings";
import { getVoice } from "./voices";
import { sharedPreparationJobs } from "../lib/sharedPreparations";

export interface PreparationJob {
  id: string;
  docId: string;
  title: string;
  voice: Voice;
  openaiModel: string;
  wordTimings: boolean;
  status: "queued" | "preparing" | "saving" | "ready" | "error" | "cancelled";
  done: number;
  total: number;
  message?: string;
  /** How far the step the message names has got, when it can be counted: descriptions written, passages saved */
  step?: { done: number; total: number };
  worker?: string;
  /** Set when a queued reading can only run on one machine. */
  waitingFor?: string;
  /** Set only when the reader explicitly requests an offline copy. */
  saveToDevice?: boolean;
  serverId?: string;
  remote?: boolean;
  /** When it joined the queue. */
  createdAt?: number;
  /** Waiting readings the server will prepare before this one. */
  ahead?: number;
  /** Moved to the front of the queue. */
  prioritized?: boolean;
  /** Its machine is preparing another reading. */
  busy?: boolean;
}

export const isPreparing = (job: PreparationJob) => ["queued", "preparing", "saving"].includes(job.status);
/** Whether audio for any of these documents is being made right now, not only waiting its turn. */
export const useWorking = (docIds: readonly string[]) =>
  usePreparation((s) => s.jobs.some((job) => (job.status === "preparing" || (job.status === "saving" && job.message !== WAITING_TO_SAVE)) && docIds.includes(job.docId)));
// Cloud providers keep bounded parallelism. VoiceStudio and Phonon submissions join
// the durable server queue, which reserves whole readings per machine: one on VoiceStudio,
// as many as the Phonon server is set to take. A server reading gives up its place once the
// server has made it, so the server keeps working while this device saves what it made.
export const PREPARATION_CONCURRENCY = 3;
export const PREPARATION_QUEUE_LIMIT = 20;
/** Server readings saved onto this device at once; each downloads one bounded batch at a time. */
export const SAVE_CONCURRENCY = 2;
const active = new Map<string, { controller: AbortController; provider: string; saving?: boolean }>();
let savingNow = 0;
const waitingToSave = new Set<() => void>();
const WAITING_TO_SAVE = "Waiting to save on this device";
/** Local readings moved up before the server knew of them; it is told once they are submitted. */
const raised = new Map<string, { now: boolean; sent?: boolean }>();
const SENDING = "Sending to the server…";
const HELD = "Paused while this computer is busy";
export const providerFor = (job: PreparationJob) => hasOwnServer(job.voice.engine) ? job.voice.engine : "voicestudio";
/** How long a finished reading stays in the queue before it clears itself. */
export const READY_LINGER_MS = 4000;
/** A finished reading with nothing more to say leaves the queue on its own; errors, cancellations and notes stay until cleared. */
const clearsItself = (job: PreparationJob) => job.status === "ready" && !job.message;

interface PreparationState {
  jobs: PreparationJob[];
  enqueue: (documents: { id: string; title: string }[], voices: Voice[], destination?: "server" | "device") => number;
  /** Prepare a waiting reading before the others. `now` also pauses the reading its machine is on. */
  prioritize: (id: string, now?: boolean) => Promise<void>;
  cancel: (id: string) => void;
  cancelDocument: (docId: string) => void;
  cancelAll: () => void;
  dismissFinished: () => void;
  /** Finished server readings cleared from the queue; persisted so sync doesn't bring them back. */
  hiddenShared: string[];
  sharedError: string | null;
  sharing: number;
  refreshShared: () => Promise<void>;
}

let sharedRefresh: Promise<void> | null = null;
const sameReading = (a: PreparationJob, b: PreparationJob) => a.docId === b.docId && a.voice.id === b.voice.id && a.voice.engine === b.voice.engine;

export const usePreparation = create<PreparationState>()(persist((set, get) => ({
  jobs: [],
  hiddenShared: [],
  sharedError: null,
  sharing: 0,
  async refreshShared() {
    if (!hasPreparationServer()) return;
    if (sharedRefresh) return sharedRefresh;
    sharedRefresh = (async () => {
      try {
        const catalogue = await refreshPreparationCatalog();
        const remote = sharedPreparationJobs(await docs.all(), catalogue, getVoice);
        const hidden = new Set(get().hiddenShared);
        let jobs = get().jobs.filter((job) => !job.remote);
        const seen = new Set(get().jobs.map((job) => job.id));
        for (const job of remote) {
          if (hidden.has(job.id) && !isPreparing(job)) continue;
          // Readings that finished before this device was watching have nothing to report.
          if (clearsItself(job) && !seen.has(job.id)) { hidden.add(job.id); continue; }
          const local = jobs.find((other) => sameReading(job, other));
          if (local && (isPreparing(local) || (local.serverId === job.serverId && local.status === job.status))) continue;
          jobs = jobs.filter((other) => !sameReading(job, other));
          jobs.push(job);
        }
        // Forget dismissals for readings the server no longer lists.
        const hiddenShared = remote.filter((job) => hidden.has(job.id)).map((job) => job.id);
        set({ jobs, hiddenShared, sharedError: null, sharing: sharedAudioRemaining() });
      } catch (error) {
        set({ sharedError: (error as Error).message });
      }
    })().finally(() => { sharedRefresh = null; });
    return sharedRefresh;
  },
  enqueue(documents, voices, destination = "server") {
    const jobs: PreparationJob[] = [];
    const settings = useSettings.getState();
    for (const doc of documents) for (const voice of voices) {
      if (voice.engine === LOCAL_ENGINE || !baseFor(voice.engine)) continue;
      if (destination === "server" && !preparesOnServer(voice.engine)) continue;
      if ([...get().jobs, ...jobs].some((job) => isPreparing(job) && job.docId === doc.id && job.voice.id === voice.id && job.voice.engine === voice.engine && job.openaiModel === settings.openaiModel)) continue;
      jobs.push({ saveToDevice: destination === "device", id: crypto.randomUUID(), docId: doc.id, title: doc.title, voice: { ...voice }, openaiModel: settings.openaiModel, wordTimings: settings.wordTimings, status: "queued", done: 0, total: 0, createdAt: Date.now() });
    }
    set({ jobs: [...get().jobs.filter((job) => isPreparing(job) || !jobs.some((next) => next.docId === job.docId && next.voice.id === job.voice.id)), ...jobs] });
    // Audio prepared for offline use should outlast a device that runs low on space.
    if (jobs.length && destination === "device") void keepStorage();
    drain();
    return jobs.length;
  },
  async prioritize(id, now = false) {
    const job = get().jobs.find((job) => job.id === id);
    if (!job || job.status !== "queued") return;
    if (job.serverId) {
      const status = await prioritizePreparation(job.serverId, now);
      update(id, { ahead: status.ahead, prioritized: status.prioritized, busy: status.busy });
      if (job.remote) void get().refreshShared();
      return;
    }
    // Not on the server yet: this queue's order decides what is started or submitted next.
    raised.set(id, { now });
    set({ jobs: [{ ...job, prioritized: true }, ...get().jobs.filter((other) => other.id !== id)] });
    drain();
  },
  cancel(id) {
    const job = get().jobs.find((job) => job.id === id);
    if (job?.remote && job.serverId) {
      void request(`/api/preparations/${job.serverId}`, { method: "DELETE", timeoutMs: 10_000 }).then((response) => {
        if (!response.ok) throw new Error("Could not cancel server audio preparation.");
        return get().refreshShared();
      }).catch((error) => set({ sharedError: (error as Error).message }));
      return;
    }
    active.get(id)?.controller.abort();
    set({ jobs: get().jobs.map((job) => job.id === id && isPreparing(job) ? { ...job, status: "cancelled", message: undefined } : job) });
  },
  cancelDocument(docId) {
    for (const job of get().jobs) if (job.docId === docId && isPreparing(job)) get().cancel(job.id);
  },
  cancelAll() {
    for (const job of get().jobs) if (isPreparing(job)) get().cancel(job.id);
  },
  dismissFinished() {
    const cleared = get().jobs.filter((job) => job.remote && !isPreparing(job)).map((job) => job.id);
    set({ jobs: get().jobs.filter(isPreparing), hiddenShared: [...new Set([...get().hiddenShared, ...cleared])] });
  },
}), {
  name: "readaloud:preparation-queue",
  partialize: ({ jobs, hiddenShared }) => ({ jobs: jobs.filter((job) => !job.remote), hiddenShared }),
  merge: (persisted, current) => {
    const { jobs = [], hiddenShared = [] } = (persisted ?? {}) as { jobs?: PreparationJob[]; hiddenShared?: string[] };
    const restored = jobs.filter(job => !clearsItself(job) && (job.saveToDevice || job.status !== "saving")
      && (job.saveToDevice || !isPreparing(job) || preparesOnServer(job.voice.engine))).map((job): PreparationJob => {
      // A finished job can resume downloading by ID. Older queue entries without an
      // ID go through normal preparation so the server can find or rebuild the audio.
      if (job.status === "saving" && (job.serverId || !preparesOnServer(job.voice.engine))) {
        return { ...job, message: WAITING_TO_SAVE, step: undefined };
      }
      if (job.status === "preparing" || job.status === "saving") {
        return { ...job, status: "queued", done: job.status === "saving" ? 0 : job.done,
          message: undefined, step: undefined, worker: undefined, waitingFor: undefined, ahead: undefined, busy: undefined };
      }
      return job;
    });
    return { ...current, hiddenShared, jobs: restored };
  },
  // Local storage hydrates synchronously, before usePreparation is initialized.
  // Re-enter the worker afterwards; server jobs reconnect and saved audio is reused.
  onRehydrateStorage: () => (_state, error) => { if (!error) queueMicrotask(() => { void drain(); }); },
}));

// Each finished reading is shown briefly, then leaves the queue.
const lingering = new Map<string, ReturnType<typeof setTimeout>>();
usePreparation.subscribe(({ jobs }) => {
  for (const job of jobs) {
    if (!clearsItself(job) || lingering.has(job.id)) continue;
    lingering.set(job.id, setTimeout(() => {
      lingering.delete(job.id);
      const state = usePreparation.getState();
      const finished = state.jobs.find((other) => other.id === job.id);
      if (!finished || !clearsItself(finished)) return;
      usePreparation.setState({
        jobs: state.jobs.filter((other) => other.id !== job.id),
        ...(finished.remote ? { hiddenShared: [...new Set([...state.hiddenShared, job.id])] } : {}),
      });
    }, READY_LINGER_MS));
  }
});

// A step's count belongs to its message: a new message without one drops the old count.
const update = (id: string, patch: Partial<PreparationJob>) => {
  const next = "message" in patch && !("step" in patch) ? { ...patch, step: undefined } : patch;
  usePreparation.setState((state) => ({ jobs: state.jobs.map((job) => job.id === id ? { ...job, ...next } : job) }));
};

/** The server has a reading. Refresh its catalogue so the library can show that without a device copy. */
export function noteServerPrepared() {
  if (!hasPreparationServer()) return;
  void usePreparation.getState().refreshShared().finally(() => {
    void import("./library").then(({ useLibrary }) => useLibrary.getState().refresh()).catch(() => {});
  });
}

/** Submit local work to the server's machine scheduler. Cloud voices use their
 * own pools and never occupy a machine's reservation; Phonon readings queue for the Phonon server. */
function drain() {
  const counts = new Map<string, number>();
  for (const { provider, saving } of active.values()) if (!saving) counts.set(provider, (counts.get(provider) || 0) + 1);
  for (const job of usePreparation.getState().jobs) {
    if (job.remote) continue;
    const provider = providerFor(job);
    const background = preparesOnServer(job.voice.engine);
    const limit = background ? PREPARATION_QUEUE_LIMIT : provider === "voicestudio" ? 1 : PREPARATION_CONCURRENCY;
    if (active.has(job.id)) continue;
    // Restored from before a reload: the server has made it, so only saving is left and it takes no machine.
    if (job.status === "saving") {
      const controller = new AbortController();
      active.set(job.id, { controller, provider, saving: true });
      void run(job, controller.signal).finally(() => { active.delete(job.id); drain(); });
      continue;
    }
    if (job.status !== "queued" || (counts.get(provider) || 0) >= limit) continue;
    const controller = new AbortController();
    active.set(job.id, { controller, provider });
    counts.set(provider, (counts.get(provider) || 0) + 1);
    // A server reading is not waiting for a machine until the server has it.
    update(job.id, { status: background ? "queued" : "preparing", worker: undefined, waitingFor: undefined, message: background ? SENDING : undefined });
    void run(job, controller.signal).finally(() => {
      active.delete(job.id);
      raised.delete(job.id);
      drain();
    });
  }
}

/** Wait for one of the SAVE_CONCURRENCY places to save a reading onto this device. */
async function saveTurn(signal: AbortSignal): Promise<() => void> {
  signal.throwIfAborted();
  while (savingNow >= SAVE_CONCURRENCY) {
    await new Promise<void>((resolve) => {
      const wake = () => { waitingToSave.delete(wake); signal.removeEventListener("abort", wake); resolve(); };
      waitingToSave.add(wake);
      signal.addEventListener("abort", wake, { once: true });
    });
    signal.throwIfAborted();
  }
  savingNow++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    savingNow--;
    waitingToSave.values().next().value?.();
  };
}

async function run(job: PreparationJob, signal: AbortSignal) {
  try {
    let rec = await docs.get(job.docId);
    if (!rec) throw new Error("This document is no longer in the Library.");
    signal.throwIfAborted();
    if (job.voice.id === JAMAICAN_PATOIS_VOICE_ID) {
      const prepared = await preparePatois(rec, signal, (message, step) => update(job.id, { message, step }));
      signal.throwIfAborted();
      const latest = await docs.get(job.docId);
      if (!latest || latest.text !== rec.text) throw new Error("The document changed. Prepare it again.");
      signal.throwIfAborted();
      rec = { ...latest, patois: prepared.patois };
      await docs.put(rec);
    }
    const text = job.voice.id === JAMAICAN_PATOIS_VOICE_ID ? rec.patois!.text : rec.text;
    let explained = await prepareCodeSummaries(rec, text, useSettings.getState().summaryModel, signal, (message) => update(job.id, { message }));
    signal.throwIfAborted();
    // Prepared audio keeps its wording, so every slide of a deck is described first.
    explained = await prepareVisualDescriptions(explained, text, signal, (message, step) => update(job.id, { message, step }), { all: true });
    signal.throwIfAborted();
    if (explained !== rec) {
      const latest = await docs.get(job.docId);
      signal.throwIfAborted();
      if (!latest || latest.text !== rec.text) throw new Error("The document changed. Prepare it again.");
      rec = { ...latest, codeSummaries: { ...latest.codeSummaries, ...explained.codeSummaries }, visualDescriptions: { ...latest.visualDescriptions, ...explained.visualDescriptions } };
      await docs.put(rec);
    }
    const { sentences } = segment(text, rec.codeSummaries, rec.visualDescriptions);
    const passages = planPassages(sentences);
    if (!passages.length) throw new Error("There is no text to prepare.");
    // Passages already saved on this device are not asked for or read again.
    const keyOf = (passage: { text: string }) => cacheKey({ text: passage.text, voice: job.voice.id, engine: job.voice.engine, openaiModel: job.openaiModel });
    const keys = passages.map(keyOf);
    const checkSaved = () => audioCache.hasMany(keys).catch(() => keys.map(() => false));
    const saved = job.saveToDevice ? await checkSaved() : [];
    signal.throwIfAborted();
    const kept = saved.filter(Boolean).length;
    if (kept === passages.length) {
      update(job.id, { status: "ready", done: passages.length, total: passages.length, message: undefined, worker: undefined, waitingFor: undefined });
      return;
    }
    const onServer = preparesOnServer(job.voice.engine);
    if (!onServer && !job.saveToDevice) throw new Error("Server preparation is unavailable for this voice.");
    // Restored after a reload with the server's part already done.
    const serverDone = job.status === "saving";
    update(job.id, { total: passages.length, done: Math.max(job.done, kept), message: onServer && !serverDone ? SENDING : undefined });
    if (onServer && !serverDone) {
      await prepareInBackground(passages.map((passage) => ({
        text: passage.text, voice: job.voice.id, engine: job.voice.engine, profile: job.voice.kind === "profile",
      })), 0, (done, total, status) => {
        if (signal.aborted) return;
        const move = raised.get(job.id);
        if (move && !move.sent && status?.id) {
          move.sent = true;
          void prioritizePreparation(status.id, move.now).catch(() => {}).finally(() => raised.delete(job.id));
        }
        update(job.id, {
          done, total, status: status?.queued || status?.submitting ? "queued" : "preparing", worker: status?.worker, waitingFor: status?.waitingFor,
          ...(status?.id ? { serverId: status.id } : {}), message: status?.unreachable ? "Can't reach the server. Retrying…" : status?.submitting ? SENDING : status?.held ? HELD : undefined,
          // A lost connection says nothing about the queue; keep the last answer.
          ...(status?.unreachable ? {} : { ahead: status?.ahead, busy: status?.busy, prioritized: status?.prioritized || (status?.queued && raised.has(job.id)) || undefined }),
        });
      }, signal, !!job.saveToDevice);
      signal.throwIfAborted();
      if (!job.saveToDevice) {
        update(job.id, { status: "ready", done: passages.length, total: passages.length, message: undefined, worker: undefined, waitingFor: undefined });
        noteServerPrepared();
        return;
      }
      // The server is done with it: its place goes to the next reading while this one saves.
      const entry = active.get(job.id);
      if (entry) entry.saving = true;
      drain();
      update(job.id, { status: "saving", worker: undefined, waitingFor: undefined, message: WAITING_TO_SAVE, ahead: undefined, busy: undefined, prioritized: undefined });
    }
    const release = onServer ? await saveTurn(signal) : undefined;
    try {
      // Another reading or the player may have saved shared passages while this one waited.
      const current = onServer ? await checkSaved() : saved;
      signal.throwIfAborted();
      const missing = passages.filter((_, i) => !current[i]);
      let stored = passages.length - missing.length;
      if (onServer) update(job.id, { message: undefined, step: { done: stored, total: passages.length } });
      const progress = (count: number) => {
        stored += count;
        update(job.id, { done: Math.max(usePreparation.getState().jobs.find((j) => j.id === job.id)?.done || 0, stored), ...(onServer ? { step: { done: stored, total: passages.length } } : {}) });
      };
      let batchId = onServer ? usePreparation.getState().jobs.find(j => j.id === job.id)?.serverId : undefined;
      for (let offset = 0; offset < missing.length;) {
        signal.throwIfAborted();
        const group = missing.slice(offset, offset + (batchId ? PREPARED_BATCH_SIZE : 1)).map(passage => ({
          index: passage.index,
          request: {
            text: passage.text, voice: job.voice.id, engine: job.voice.engine, openaiModel: job.openaiModel, docId: job.docId,
            profile: job.voice.kind === "profile", wordTimings: job.wordTimings,
            words: passage.parts.flat(), parts: passage.parts,
            sentences: sentences.slice(passage.start, passage.end).map((s) => s.text),
            fallbackLocal: false, requireSaved: true, signal,
          },
        }));
        const batch = batchId ? await savePreparedBatch(batchId, group, signal) : null;
        signal.throwIfAborted();
        if (!batch) batchId = undefined;
        const consumed = group.slice(0, batch?.count ?? group.length);
        const remaining = consumed.filter(({ request }) => !batch?.saved.has(cacheKey(request)));
        if (consumed.length > remaining.length) progress(consumed.length - remaining.length);
        for (const { request } of remaining) {
          signal.throwIfAborted();
          const chunk = await synthesize(request);
          signal.throwIfAborted();
          if (!chunk.audio) throw new Error("This voice did not return audio to prepare.");
          // Older sentence clips can be joined in memory; those are already safely cached.
          if (chunk.source !== "cache" && !(await audioCache.has(cacheKey(request)))) throw new Error("Could not save prepared audio. Free some storage and retry.");
          progress(1);
        }
        offset += consumed.length;
      }
    } finally {
      release?.();
    }
    signal.throwIfAborted();
    update(job.id, { status: "ready" });
  } catch (error) {
    if (!signal.aborted && error instanceof ExpiredPreparation) {
      // Leave the save slot. drain() schedules a replacement within the normal server
      // queue limit, and prepareInBackground marks passages already on this device.
      update(job.id, { status: "queued", serverId: undefined, done: 0, message: "Preparing missing audio again…", worker: undefined, waitingFor: undefined, ahead: undefined, busy: undefined });
      return;
    }
    if (!signal.aborted && (isTransientPreparationError(error) || error instanceof ApiUnreachable || error instanceof ApiBusy)) {
      // The server has made a reading that is saving, so only its download is retried. It stays saving,
      // also when a reload cut the download off, so drain() resumes the save and never sends it again.
      const saving = usePreparation.getState().jobs.find((other) => other.id === job.id)?.status === "saving";
      update(job.id, saving ? { message: WAITING_TO_SAVE } : { status: "queued", worker: undefined, waitingFor: undefined, message: "Waiting for the speech server to reconnect…" });
      await new Promise<void>((resolve) => {
        const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", finish); resolve(); };
        const timer = setTimeout(finish, 1500);
        signal.addEventListener("abort", finish, { once: true });
        if (signal.aborted) finish();
      });
      if (signal.aborted || !saving) update(job.id, { status: signal.aborted ? "cancelled" : "queued", message: undefined });
    } else {
      update(job.id, signal.aborted ? { status: "cancelled", message: undefined } : { status: "error", message: unavailableMessage(error) });
    }
  }
}
