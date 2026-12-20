import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { readsOf, type LibraryChange, type PendingChange } from "./libraryProtocol";
import { uid } from "./hash";
import type { DocLink } from "./links";
import { deviceStorage } from "./storage";
import { audioLimitFor, DEFAULT_AUDIO_LIMIT, type AudioLimitChoice } from "./audioLimit";

export type DocSource = "paste" | "url" | "file" | "share" | "sample";

/** Catalogue details for research: read from the page when fetched, editable in the Reader. */
export interface DocMeta {
  /** The original link, for citing and revisiting */
  url?: string;
  author?: string;
  /** As published: a YYYY-MM-DD date when the page gave one */
  published?: string;
  site?: string;
  description?: string;
  notes?: string;
}

/** A chapter's place in a book that was imported as one document per chapter. */
export interface DocBook {
  /** The same on every chapter of the book */
  id: string;
  /** The book's title; the document's own title is the chapter's */
  title: string;
  /** This chapter's number, from 1 */
  chapter: number;
  /** Chapters in the book, whether or not they are in the library */
  chapters: number;
  /** A course: its chapters are lectures, and more are posted as it runs */
  kind?: "course";
  /** The page that lists the chapters, when a chapter's own page does not */
  contents?: string;
}

/** Library category: suggested by Jev (with its confidence) or chosen by you. */
export interface DocCategory {
  name: string;
  by: "jev" | "you";
  /** Jev's confidence in its pick, 0..1 */
  confidence?: number;
  model?: string;
  at: number;
}

/** Jev's view of whether a document deserves a paid (premium) narration. */
export type PremiumFitLevel = "strong" | "good" | "weak";
export interface PremiumFit {
  fit: PremiumFitLevel;
  /** Jev's confidence in its pick, 0..1 */
  confidence?: number;
  model?: string;
  /** Fingerprint of the text that was judged (see summarySource) */
  source: string;
  at: number;
}

export interface DocRecord {
  id: string;
  title: string;
  text: string;
  /** Cached adaptation; the original text remains intact. */
  patois?: { sourceText: string; text: string; version: number };
  /** LLM summary of `text`; `source` fingerprints the text it was made from. */
  summary?: { source: string; text: string; model: string; version: number; createdAt: number };
  /** Spoken explanations keyed by code content, shared across voices and devices. */
  codeSummaries?: Record<string, string>;
  /** Cached descriptions keyed by visual source, alt text, and caption. */
  visualDescriptions?: Record<string, string>;
  /** The post's video has been transcribed into `text` (see videoTranscript.ts); `seconds` is the video's length. */
  transcript?: { seconds: number; at: number };
  meta?: DocMeta;
  book?: DocBook;
  category?: DocCategory;
  /** When you favorited it. Favorites are assessed as candidates for a premium read. */
  favoritedAt?: number;
  premium?: PremiumFit;
  source: DocSource;
  /** Hostname for URLs, file name for uploads, "Pasted text" otherwise */
  domain: string;
  /** Hyperlinks to other sites, in document order and without duplicates. */
  links?: DocLink[];
  /** Per-document voice override */
  voice: string | null;
  chars: number;
  createdAt: number;
  updatedAt: number;
}

export interface PositionRecord {
  docId: string;
  variant?: "original" | "patois";
  narrationVersion?: number;
  index: number;
  /** seconds into the sentence at 1× */
  offset: number;
  /** 0..1 */
  fraction: number;
  /** total duration estimate at 1× */
  total: number;
  /** Complete readings so far; survives rereads, which restart the fraction. */
  reads?: number;
  updatedAt: number;
}

export interface WordTiming {
  start: number;
  end: number;
}

export interface AudioRecord {
  key: string;
  blob: Blob;
  mime: string;
  duration: number;
  words?: WordTiming[];
  /** Sentence starts inside a passage clip (see Chunk.starts); recorded with the words the clip was planned from. */
  starts?: number[];
  lead?: number;
  tail?: number;
  loudness?: number;
  /** See Chunk.voiced; absent on clips stored before it was measured. */
  voiced?: number;
  createdAt: number;
  /** Size of `blob`; absent on clips stored before sizes were recorded. */
  bytes?: number;
}

interface Schema extends DBSchema {
  docs: { key: string; value: DocRecord; indexes: { updatedAt: number } };
  positions: { key: string; value: PositionRecord };
  audio: { key: string; value: AudioRecord; indexes: { createdAt: number } };
  outbox: { key: string; value: PendingChange };
  meta: { key: string; value: boolean };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

export function db(): Promise<IDBPDatabase<Schema>> {
  if (!dbp) {
    dbp = openDB<Schema>("readaloud", 2, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          const docs = d.createObjectStore("docs", { keyPath: "id" });
          docs.createIndex("updatedAt", "updatedAt");
          d.createObjectStore("positions", { keyPath: "docId" });
          const audio = d.createObjectStore("audio", { keyPath: "key" });
          audio.createIndex("createdAt", "createdAt");
        }
        d.createObjectStore("outbox", { keyPath: "key" });
        d.createObjectStore("meta");
      },
      blocking() { void dbp?.then((d) => d.close()); dbp = null; },
      terminated() { dbp = null; },
    });
    const opening = dbp;
    opening.catch(() => { if (dbp === opening) dbp = null; });
  }
  return dbp;
}

// iOS can drop the IndexedDB connection while the app is in the background, sometimes without
// closing it, and every later save then fails. Open a fresh connection on return, and close the
// old one once whoever still holds it (a sync takes at most a minute) has finished with it.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !dbp) return;
    const old = dbp;
    dbp = null;
    setTimeout(() => { old.then((d) => d.close(), () => {}); }, 60_000);
  });
}

const libraryListeners = new Set<() => void>();
export function subscribeLibraryWrites(listener: () => void) {
  libraryListeners.add(listener);
  return () => { libraryListeners.delete(listener); };
}
const notifyLibrary = () => libraryListeners.forEach((listener) => listener());
export function pendingChange(key: string, change: LibraryChange): PendingChange {
  return { key, token: uid(), change };
}

export const docs = {
  async all(): Promise<DocRecord[]> {
    const d = await db();
    const list = await d.getAllFromIndex("docs", "updatedAt");
    return list.reverse();
  },
  get: async (id: string) => (await db()).get("docs", id),
  async put(rec: DocRecord) {
    const d = await db();
    const tx = d.transaction(["docs", "outbox"], "readwrite");
    const key = `doc:${rec.id}`;
    // A job that read the document before it was deleted saves it after: keep the queued delete,
    // or the server never hears of it and the document comes back on every device.
    if ((await tx.objectStore("outbox").get(key))?.change.kind !== "delete") {
      const record = { ...rec, updatedAt: Math.max(Date.now(), rec.updatedAt) };
      // Cache and outbox commit together, including offline writes.
      await tx.objectStore("docs").put(record);
      await tx.objectStore("outbox").put(pendingChange(key, { kind: "doc", record }));
    }
    await tx.done;
    notifyLibrary();
    return rec.id;
  },
  async delete(id: string) {
    const d = await db();
    const tx = d.transaction(["docs", "positions", "outbox"], "readwrite");
    await tx.objectStore("docs").delete(id);
    await tx.objectStore("positions").delete(id);
    await tx.objectStore("outbox").delete(`position:${id}`);
    await tx.objectStore("outbox").put(pendingChange(`doc:${id}`, { kind: "delete", docId: id }));
    await tx.done;
    notifyLibrary();
  },
};

export const positions = {
  get: async (docId: string) => (await db()).get("positions", docId),
  all: async () => (await db()).getAll("positions"),
  /** Save a listening position. `completed` counts one more full reading; the count otherwise carries over. */
  async put(rec: PositionRecord, opts: { completed?: boolean } = {}) {
    const d = await db();
    const tx = d.transaction(["docs", "positions", "outbox"], "readwrite");
    if (await tx.objectStore("docs").get(rec.docId)) {
      const previous = await tx.objectStore("positions").get(rec.docId);
      const reads = (rec.reads ?? readsOf(previous)) + (opts.completed ? 1 : 0);
      const record: PositionRecord = reads > 0 ? { ...rec, reads } : rec;
      await tx.objectStore("positions").put(record);
      await tx.objectStore("outbox").put(pendingChange(`position:${rec.docId}`, { kind: "position", record }));
    }
    await tx.done;
    notifyLibrary();
    return rec.docId;
  },
};

/** Making room stops this far below the limit, so a full cache is not trimmed on every save. */
export const AUDIO_CACHE_ROOM = 0.9;

export interface AudioUsage { clips: number; bytes: number }
/** Something the person should hear about: older clips made room, or the device refused a save. */
export type AudioNotice = { kind: "trimmed"; clips: number; limit: number } | { kind: "full" };

const audioListeners = new Set<() => void>();
const notifyAudio = () => audioListeners.forEach((listener) => listener());
const noticeListeners = new Set<(notice: AudioNotice) => void>();
const announce = (notice: AudioNotice) => noticeListeners.forEach((listener) => listener(notice));

/** Bytes of audio believed stored: measured, then added to by this tab's saves. Null means measure first. */
let stored: number | null = null;
/** Saves since the last measure. Another tab's saves are only seen by measuring, so measure again after this many. */
let unmeasured = 0;
const REMEASURE_AFTER = 200;
/** The limit when it was last worked out. */
let limit: number | null = null;
let upkeep: Promise<void> | null = null;
let fullAnnounced = false;
/** How much audio to keep, as chosen in Settings → Storage. */
let chosen: AudioLimitChoice = DEFAULT_AUDIO_LIMIT;

const sizeOf = (rec: AudioRecord) => rec.bytes ?? rec.blob?.size ?? 0;

async function audioLimit(): Promise<number> {
  limit = audioLimitFor((await deviceStorage()).allowed, chosen);
  return limit;
}

async function measureAudio(): Promise<AudioUsage> {
  let clips = 0, bytes = 0;
  for (let cur = await (await db()).transaction("audio").store.openCursor(); cur; cur = await cur.continue()) {
    clips++;
    bytes += sizeOf(cur.value);
  }
  stored = bytes;
  unmeasured = 0;
  return { clips, bytes };
}

/** Delete the oldest clips until at most `target` bytes remain. Returns how many went. */
async function trimAudio(target: number): Promise<number> {
  let { bytes } = await measureAudio();
  let removed = 0;
  const tx = (await db()).transaction("audio", "readwrite");
  for (let cur = await tx.store.index("createdAt").openCursor(); cur && bytes > target; cur = await cur.continue()) {
    bytes -= sizeOf(cur.value);
    await cur.delete();
    removed++;
  }
  await tx.done;
  stored = bytes;
  return removed;
}

/** Measure once per visit, then make room whenever the audio outgrows its limit. Runs behind playback, one pass at a time. */
function keepWithinLimit(): Promise<void> {
  upkeep ??= (async () => {
    try {
      const max = await audioLimit();
      if (stored === null) await measureAudio();
      if ((stored ?? 0) <= max) return;
      const clips = await trimAudio(max * AUDIO_CACHE_ROOM);
      if (clips) {
        notifyAudio();
        announce({ kind: "trimmed", clips, limit: max });
      }
    } catch {
      /* storage unavailable: the next save tries again */
    } finally {
      upkeep = null;
    }
  })();
  return upkeep;
}

/** Use the amount chosen in Settings → Storage. A smaller one removes the oldest clips past it now. */
export function chooseAudioLimit(choice: AudioLimitChoice): Promise<void> {
  if (choice === chosen) return upkeep ?? Promise.resolve();
  chosen = choice;
  limit = null;
  // A pass already running uses the old amount; check again once it ends.
  return (upkeep ?? Promise.resolve()).then(keepWithinLimit);
}

function audioWritten(bytes: number, count: number) {
  if (stored !== null) stored += bytes;
  unmeasured += count;
  if (unmeasured >= REMEASURE_AFTER) stored = null;
  if (stored === null || limit === null || stored > limit) void keepWithinLimit();
  notifyAudio();
}

export const audioCache = {
  get: async (key: string) => (await db()).get("audio", key),
  /** Read coverage without loading audio blobs into memory. */
  keys: async () => (await db()).getAllKeys("audio"),
  /** Whether a clip is saved, without loading its audio. */
  has: async (key: string) => (await (await db()).getKey("audio", key)) !== undefined,
  /** Check a reading in one read transaction, without loading any audio blobs. */
  async hasMany(keys: string[]): Promise<boolean[]> {
    const { store } = (await db()).transaction("audio");
    return Promise.all(keys.map(async key => (await store.getKey(key)) !== undefined));
  },
  subscribe(listener: () => void) {
    audioListeners.add(listener);
    return () => { audioListeners.delete(listener); };
  },
  /** Hear when older clips were removed to make room, or when the device refused a save. */
  onNotice(listener: (notice: AudioNotice) => void) {
    noticeListeners.add(listener);
    return () => { noticeListeners.delete(listener); };
  },
  async put(rec: AudioRecord) {
    const bytes = rec.blob.size;
    try {
      await (await db()).put("audio", { ...rec, bytes });
    } catch (error) {
      // The device is out of room for this site. Say so once, not for every passage.
      if ((error as { name?: string } | null)?.name === "QuotaExceededError" && !fullAnnounced) {
        fullAnnounced = true;
        announce({ kind: "full" });
      }
      throw error;
    }
    audioWritten(bytes, 1);
  },
  /**
   * Save many clips at once, as an import does: a batch per transaction, then one check of the limit.
   * A device out of room throws QuotaExceededError, with the batches before it kept.
   */
  async putMany(records: AudioRecord[]) {
    if (!records.length) return;
    const tx = (await db()).transaction("audio", "readwrite");
    try {
      await Promise.all([tx.done, ...records.map(rec => tx.store.put({ ...rec, bytes: rec.blob.size }))]);
    } catch (error) {
      if ((error as { name?: string } | null)?.name === "QuotaExceededError" && !fullAnnounced) {
        fullAnnounced = true;
        announce({ kind: "full" });
      }
      throw error;
    }
    audioWritten(records.reduce((total, rec) => total + rec.blob.size, 0), records.length);
  },
  /** Remove these clips; keys not saved are ignored. */
  async remove(keys: Iterable<string>) {
    const tx = (await db()).transaction("audio", "readwrite");
    for (const key of keys) void tx.store.delete(key);
    await tx.done;
    stored = null;
    notifyAudio();
  },
  async sizes(): Promise<Map<string, number>> {
    const sizes = new Map<string, number>();
    for (let cur = await (await db()).transaction("audio").store.openCursor(); cur; cur = await cur.continue()) sizes.set(cur.key, sizeOf(cur.value));
    return sizes;
  },
  /** What is stored now, after any pass that is making room has finished. */
  async usage(): Promise<AudioUsage> {
    await upkeep;
    return measureAudio();
  },
  async clear() {
    await (await db()).clear("audio");
    stored = 0;
    fullAnnounced = false;
    notifyAudio();
  },
};
