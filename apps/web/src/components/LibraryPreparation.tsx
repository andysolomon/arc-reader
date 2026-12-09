import { useMemo, useRef, useState } from "react";
import { Button, Dialog, Input, ProgressBar, ProgressRing, Segmented, VoiceServiceName, cn } from "@readaloud/ui";
import { ChevronsUp, Download, Search, Volume2, Zap } from "lucide-react";
import { JAMAICAN_PATOIS_VOICE_ID, voiceSource } from "../data/voices";
import { FISH_ENGINE, FISH_MODEL, baseFor, cacheKeyPrefix, isPaidEngine, openaiModelFor, preparesOnServer } from "../engine/providers";
import { remainingBytes } from "../lib/audioSize";
import { planReading } from "../lib/prepared";
import { partNames } from "../lib/book";
import { queueBookLine, shelfPercent, shelfPreparation, type ShelfVoice } from "../lib/shelfPreparation";
import { formatBytes } from "../lib/storage";
import { useDeviceAudio } from "../state/deviceAudio";
import { useLibrary } from "../state/library";
import { readingCost } from "../lib/premiumEstimate";
import { formatUsd } from "../lib/usage";
import { usePremiumContext } from "../state/premium";
import { LOCAL_ENGINE } from "../engine/types";
import { isPreparing, PREPARATION_CONCURRENCY, providerFor, usePreparation, type PreparationJob } from "../state/preparation";
import { getVoice, isLocalVoice, useVoices } from "../state/voices";
import { useSettings } from "../state/settings";
import { toast } from "../state/toast";
import type { LibraryItem } from "../state/library";
import type { PreparedVoice } from "../lib/prepared";
import { usePlayer } from "../state/player";
import { catalogue } from "../lib/postTitle";
import { dateLabel } from "../lib/dates";

/** One document read in one voice. */
export interface Reading { docId: string; voiceId: string; engine: string }
const sameReading = (job: PreparationJob, reading: Reading, openaiModel: string) => job.docId === reading.docId && job.voice.id === reading.voiceId
  && job.voice.engine === reading.engine && (reading.engine !== "openai" || job.remote || job.openaiModel === openaiModel);

/** One voice's audio for a document as a list shows it: how much is saved, and what is happening to it now. */
export interface ReadingStatus {
  voice: PreparedVoice;
  reading: Reading;
  /** 0..1: how much of the audio exists, saved on this device or generated in the run under way, whichever is further */
  fraction: number;
  /** 0..1 stored on this device, only while the made audio is being copied here */
  saved: number | null;
  /** Queued, being made or being saved right now */
  active: boolean;
  stage?: string;
  /** The few words a chip needs beside the ring: only partial audio and work in progress need any */
  detail: string | null;
  label: string;
  /** The voice the document is read in */
  isReading: boolean;
  /** Nothing saved and nothing on the way */
  empty: boolean;
}

/**
 * Every voice with audio for a document or on its way to having some, the reading voice first.
 * The reading the player is preparing for the open document counts as work in progress too.
 */
export function useReadings(it: LibraryItem, defaultVoice: string): { voiceId: string; /** Read live by the browser, which saves nothing */ live: boolean; readings: ReadingStatus[] } {
  const jobs = usePreparation((s) => s.jobs);
  const openaiModel = useSettings((s) => s.openaiModel);
  useVoices((s) => s.voices);
  const playing = usePlayer((s) => (s.doc?.id === it.rec.id ? s.prerendering : null));
  const playingVoice = usePlayer((s) => (s.doc?.id === it.rec.id && s.prerendering ? s.voiceId : null));
  const voiceId = it.rec.voice ?? defaultVoice;
  const prepared = [...it.prepared];
  for (const job of jobs) {
    if (job.docId === it.rec.id && isPreparing(job) && !prepared.some((v) => v.voiceId === job.voice.id)) prepared.push({ voiceId: job.voice.id, name: job.voice.name, engine: job.voice.engine, fraction: 0 });
  }
  if (playingVoice && !prepared.some((v) => v.voiceId === playingVoice)) {
    const voice = getVoice(playingVoice);
    prepared.push({ voiceId: playingVoice, name: voice.name, engine: voice.engine, fraction: 0 });
  }
  // The voice this document is read in leads, whether or not it has audio saved.
  const reading = prepared.find((v) => v.voiceId === voiceId);
  const live = !reading && isLocalVoice(voiceId);
  if (!reading && !live) {
    const voice = getVoice(voiceId);
    prepared.unshift({ voiceId, name: voice.name, engine: voice.engine, fraction: 0 });
  } else if (reading) {
    prepared.unshift(...prepared.splice(prepared.indexOf(reading), 1));
  }
  const readings = prepared.map((voice): ReadingStatus => {
    const job = jobs.find((j) => j.docId === it.rec.id && j.voice.id === voice.voiceId && j.voice.engine === voice.engine && (voice.engine !== "openai" || j.openaiModel === openaiModel) && isPreparing(j));
    // Without a queued job, the player may still be preparing this voice for the document it has open.
    const player = !job && playing && voice.voiceId === playingVoice ? playing : null;
    const counted = job ?? player;
    // Server generation precedes downloading into the browser's audio cache.
    // While a reading is being made, its confirmed passage count is the live progress.
    const generated = counted && counted.total > 0 ? Math.max(0, Math.min(1, counted.done / counted.total)) : null;
    // A run starts its count at zero even when most of the audio is already saved; the ring shows what exists.
    const fraction = Math.max(generated ?? 0, voice.fraction);
    const percent = Math.floor((generated ?? fraction) * 100);
    const stage = job
      ? job.message ?? (job.status === "queued" ? (job.waitingFor ? `Waiting for ${job.waitingFor}` : "Queued") : job.status === "saving" ? "Saving audio on this device" : job.worker ? `Preparing on ${job.worker}` : "Preparing")
      : player ? (player.unreachable ? "Can’t reach server" : "Preparing") : undefined;
    // The made audio is copied here passage by passage; until the copy starts, the library's last look at this device stands.
    const saved = job?.status === "saving" ? Math.max(voice.stored ?? voice.fraction, job.step && job.step.total > 0 ? Math.min(1, job.step.done / job.step.total) : 0) : null;
    const progress = counted && counted.total > 0 ? `${percent}% generated · ${counted.done}/${counted.total} passages` : `${percent}% prepared`;
    return {
      voice, reading: { docId: it.rec.id, voiceId: voice.voiceId, engine: voice.engine }, fraction, saved, active: !!counted, stage,
      detail: counted ? (counted.total > 0 ? `${percent}% · ${counted.done}/${counted.total}` : null) : percent > 0 && percent < 100 ? `${percent}%` : null,
      label: `${voice.name}: ${progress}${stage ? ` · ${stage}` : ""}`,
      isReading: voice.voiceId === voiceId,
      empty: !counted && percent === 0,
    };
  });
  return { voiceId, live, readings };
}

export function PreparedStatus({ it, defaultVoice, onDetails, className }: { it: LibraryItem; defaultVoice: string; onDetails: (reading: Reading) => void; className?: string }) {
  const { voiceId, live, readings } = useReadings(it, defaultVoice);
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} role="group" aria-label="Prepared audio">
      {live && (
        <span className="mr-1 inline-flex h-7 items-center gap-1.5 whitespace-nowrap text-[12px] text-fg2" title="Reading voice">
          <Volume2 size={13} strokeWidth={1.5} className="shrink-0 text-fg3" aria-hidden />
          <span className="sr-only">Reading voice</span>
          <span><VoiceServiceName source={voiceSource(getVoice(voiceId))}>{getVoice(voiceId).name}</VoiceServiceName> · live audio</span>
        </span>
      )}
      {readings.map(({ voice, reading, fraction, saved, active, stage, detail, label, isReading, empty }) => (
        // The ring and outline carry the two ends: full is ready, empty and dashed is not prepared. Only partial audio needs words.
        <button
          key={voice.voiceId}
          type="button"
          onClick={() => onDetails(reading)}
          aria-haspopup="dialog"
          title={`${isReading ? "Reading voice · " : ""}${empty ? `${voice.name}: not prepared` : label}`}
          data-reading-voice={isReading || undefined}
          className={cn("inline-flex h-7 max-w-full items-center gap-1.5 rounded-pill border bg-bg pl-1.5 pr-2.5 text-left text-[12px] text-fg2 transition-colors duration-fast hover:border-fg3 hover:text-fg", active ? "border-[color-mix(in_oklch,var(--accent)_45%,var(--line))]" : "border-line", empty && "border-dashed bg-transparent")}
        >
          <ProgressRing value={fraction} size={18} stroke={2} label={label} />
          {isReading && <><Volume2 size={13} strokeWidth={1.5} className="-mr-0.5 shrink-0" aria-hidden /><span className="sr-only">Reading voice</span></>}
          <VoiceServiceName source={voiceSource(voice)} className="whitespace-nowrap">{voice.name}</VoiceServiceName>
          {detail && <span className="whitespace-nowrap tabular-nums">{detail}</span>}
          {saved !== null && <SavingRing value={saved} size={16} label={`${voice.name}: ${Math.floor(saved * 100)}% saved on this device`} />}
          {stage && <span className="min-w-0 truncate text-accent">{stage}</span>}
        </button>
      ))}
    </div>
  );
}

/** How much of the made audio is stored on this device, beside the ring for how much is made. */
function SavingRing({ value, size, label }: { value: number; size: number; label?: string }) {
  const ring = <ProgressRing value={value} size={size} stroke={1.5} label={label} />;
  return label ? <span className="ml-0.5 shrink-0">{ring}</span> : <span aria-hidden className="ml-0.5 shrink-0">{ring}</span>;
}

const CHIP = "inline-flex h-6 max-w-full items-center gap-1 rounded-pill border bg-bg pl-1 pr-2 text-left text-[11px] text-fg2";
const BUSY = "border-[color-mix(in_oklch,var(--accent)_45%,var(--line))]";

/**
 * The same readings in the space of a sidebar row: only the voices with audio made or on its
 * way, each opening its details. A document nothing was made for adds no line.
 */
export function PreparedSummary({ it, defaultVoice, onDetails, className }: { it: LibraryItem; defaultVoice: string; onDetails: (reading: Reading) => void; className?: string }) {
  const made = useReadings(it, defaultVoice).readings.filter((r) => !r.empty);
  if (!made.length) return null;
  return (
    <div className={cn("flex flex-wrap gap-1", className)} role="group" aria-label="Audio made">
      {made.map(({ voice, reading, fraction, saved, active, stage, detail, label }) => (
        <button key={voice.voiceId} type="button" onClick={() => onDetails(reading)} aria-haspopup="dialog" title={saved === null ? label : `${label} · ${Math.floor(saved * 100)}% saved`} className={cn(CHIP, "hit-44 transition-colors duration-fast hover:border-fg3 hover:text-fg", active ? BUSY : "border-line")}>
          {/* The words beside it say what the ring shows. */}
          <span aria-hidden className="shrink-0"><ProgressRing value={fraction} size={16} stroke={1.75} /></span>
          <VoiceServiceName source={voiceSource(voice)} className="whitespace-nowrap">{voice.name}</VoiceServiceName>
          {detail && <span className="whitespace-nowrap tabular-nums">{detail}</span>}
          {saved !== null && <SavingRing value={saved} size={14} />}
          {stage && <span className="min-w-0 truncate text-accent">{stage}</span>}
          {!detail && !stage && <span className="sr-only">prepared</span>}
        </button>
      ))}
    </div>
  );
}

/** For each voice, how much of a book or series is prepared, counting the readings being made now. */
export function useShelfPreparation(items: LibraryItem[]): ShelfVoice[] {
  const jobs = usePreparation((s) => s.jobs);
  return useMemo(() => shelfPreparation(items.map((it) => ({ id: it.rec.id, duration: it.duration, prepared: it.prepared })), jobs.filter(isPreparing)), [items, jobs]);
}

/** One voice's share of a whole book in words: "42% of the book · 3 of 12 chapters prepared". */
export function shelfLabel(tally: ShelfVoice, book?: { kind?: "course" } | null, whole = partNames(book).whole): string {
  const { many } = partNames(book);
  const making = tally.busy - tally.saving;
  const busy = [making && `${making} being prepared`, tally.saving && `${tally.saving} being saved on this device (${Math.floor(tally.saved * 100)}% of the ${whole} saved)`].filter(Boolean).join(" · ");
  return `${shelfPercent(tally)}% of the ${whole} · ${tally.complete} of ${tally.chapters} ${many} prepared${busy ? ` · ${busy}` : ""}`;
}

/**
 * A book's readings in one line: for each voice, how much of the whole book is prepared, how many
 * chapters are complete, and whether more are being made.
 */
export function ShelfSummary({ items, className, whole }: { items: LibraryItem[]; className?: string; /** What the chapters make up, when not one book: "series" */ whole?: string }) {
  const voices = useShelfPreparation(items);
  if (!voices.length) return null;
  const book = items.find((it) => it.rec.book)?.rec.book;
  return (
    <div className={cn("flex flex-wrap gap-1", className)} role="group" aria-label="Audio made">
      {voices.map((tally) => (
        <span key={`${tally.voice.engine}:${tally.voice.voiceId}`} title={`${tally.voice.name}: ${shelfLabel(tally, book, whole)}`} className={cn(CHIP, tally.busy ? BUSY : "border-line")}>
          <span aria-hidden className="shrink-0"><ProgressRing value={tally.fraction} size={16} stroke={1.75} /></span>
          <VoiceServiceName source={voiceSource(tally.voice)} className="whitespace-nowrap">{tally.voice.name}</VoiceServiceName>
          <span className="whitespace-nowrap tabular-nums">{shelfPercent(tally)}% · {tally.complete}/{tally.chapters}</span>
          {/* The work left on its chapters: "Preparing 3", then a ring for how much is stored on this device beside "Saving 74". */}
          {tally.busy > tally.saving && <span className="min-w-0 truncate text-accent">Preparing {tally.busy - tally.saving}</span>}
          {tally.saving > 0 && <><SavingRing value={tally.saved} size={14} /><span className="whitespace-nowrap text-accent">Saving {tally.saving}</span></>}
        </span>
      ))}
    </div>
  );
}

type Destination = "server" | "device";
interface PrepareDialogProps {
  documents: LibraryItem[];
  onClose: () => void;
  onQueued?: () => void;
  deviceVoice?: string;
}

export function PrepareDialog(props: PrepareDialogProps) {
  const [destination, setDestination] = useState<Destination>(props.deviceVoice ? "device" : "server");
  return (
    <Dialog open onClose={props.onClose} title="Prepare audio" initialFocus="dialog" className="max-h-[calc(100dvh-48px)]">
      <Segmented label="Audio destination" value={destination} onChange={setDestination} options={[{ value: "server", label: "Prepare on server" }, { value: "device", label: "Save to this device" }]} />
      <PreparationChoices key={destination} {...props} destination={destination} />
    </Dialog>
  );
}

function PreparationChoices({ documents, onClose, onQueued, destination, deviceVoice }: PrepareDialogProps & { destination: Destination }) {
  const offline = destination === "device";
  const voices = useVoices((s) => s.voices);
  const defaultVoice = useSettings((s) => s.voice);
  const available = useMemo(() => voices.filter((v) => v.engine !== LOCAL_ENGINE && !!baseFor(v.engine) && (offline || preparesOnServer(v.engine))), [voices, offline]);
  const [selected, setSelected] = useState<string[]>(() => {
    // Preselect the voices a document still needs: its reading voice and any partly prepared voice, but not finished ones.
    if (offline && deviceVoice) return [deviceVoice];
    const used = new Set(documents.flatMap((it) => {
      const complete = new Set(it.prepared.filter((v) => (offline ? v.stored ?? 0 : v.server ?? 0) >= 1).map((v) => v.voiceId));
      return [it.rec.voice ?? defaultVoice, ...it.prepared.map((v) => v.voiceId)].filter((id) => !complete.has(id));
    }));
    return available.filter((v) => used.has(v.id)).map((v) => v.id);
  });
  const [query, setQuery] = useState("");
  const chosen = available.filter((v) => selected.includes(v.id));
  const shown = available.filter((v) => `${v.name} ${voiceSource(v)}`.toLowerCase().includes(query.trim().toLowerCase()));
  const paid = chosen.some((v) => isPaidEngine(v.engine));
  const premium = usePremiumContext();
  const openaiModel = useSettings((s) => s.openaiModel);
  // What the paid voices would bill for audio not saved yet, before any is made.
  const paidCosts = useMemo(() => chosen.filter((v) => isPaidEngine(v.engine)).flatMap((voice) => {
    const provider = voice.engine === FISH_ENGINE ? "fish" as const : "openai" as const;
    const model = provider === "fish" ? FISH_MODEL : openaiModelFor({ voice: voice.id, openaiModel });
    let total = 0;
    for (const it of documents) {
      const rec = voice.id === JAMAICAN_PATOIS_VOICE_ID && it.rec.patois ? { ...it.rec, text: it.rec.patois.text } : it.rec;
      const cost = readingCost(rec, provider, model, premium.calibration, { explainable: premium.explainable });
      if (cost === null) return [];
      total += cost * (1 - (it.prepared.find((p) => p.voiceId === voice.id)?.fraction ?? 0));
    }
    return [{ name: voice.name, cost: total }];
  }), [chosen, documents, openaiModel, premium]);
  const start = () => {
    const count = usePreparation.getState().enqueue(documents.map((it) => it.rec), chosen, destination);
    toast(count ? `Queued ${count} ${count === 1 ? "reading" : "readings"} to ${offline ? "save on this device" : "prepare on the server"}` : "These readings are already queued");
    onQueued?.();
    onClose();
  };
  return (
    <>
      <p className="m-0 text-sm text-fg2">Choose voices for {documents.length === 1 ? `“${catalogue(documents[0].rec).title}”` : `${documents.length} documents`}. {offline ? "Keep this tab open while the audio is saved for offline playback." : "The server keeps the prepared audio for online playback."}</p>
      {offline && <p className="m-0 text-[12px] text-fg2">VoiceStudio prepares one reading at a time on each configured machine and queues the rest. Cloud providers run independently, with up to {PREPARATION_CONCURRENCY} readings each.</p>}
      {available.length > 0 ? <>
        <Input leading={<Search size={16} aria-hidden />} aria-label="Search preparation voices" placeholder="Find a voice or provider" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div role="group" aria-label="Preparation voices" className="flex min-h-0 max-h-[42dvh] flex-col gap-1 overflow-y-auto rounded-control border border-line p-2">
          <div className="px-2 text-[12px] text-fg2">Voices · {chosen.length} selected</div>
          {shown.map((voice) => (
            <label key={voice.id} className="flex shrink-0 cursor-pointer items-center gap-3 rounded-control p-2 hover:bg-bg3">
              <input type="checkbox" className="size-4 shrink-0 accent-[var(--accent)]" checked={selected.includes(voice.id)} onChange={(e) => setSelected((prev) => e.target.checked ? [...prev, voice.id] : prev.filter((id) => id !== voice.id))} />
              <VoiceServiceName source={voiceSource(voice)} className="flex-1 text-sm">{voice.name}</VoiceServiceName>
            </label>
          ))}
          {shown.length === 0 && <p className="p-2 text-sm text-fg2">No voices match.</p>}
        </div>
        {paid && <p className="m-0 text-[12px] text-fg2">ChatGPT and Fish voices bill uncached audio for the full document in each selected voice. Jamaican Patois also bills a text rewrite.</p>}
        {paidCosts.length > 0 && (
          <p className="m-0 text-[13px] text-fg" aria-label="Estimated cost">
            Estimated cost ≈{formatUsd(paidCosts.reduce((n, c) => n + c.cost, 0))}
            {paidCosts.length > 1 && <span className="text-fg2"> · {paidCosts.map((c) => `${c.name} ≈${formatUsd(c.cost)}`).join(" · ")}</span>}
            <span className="text-fg2"> · audio already saved is not billed again</span>
          </p>
        )}
      </> : <p className="m-0 text-sm text-fg2">Connect a speech provider to prepare audio. The browser voice speaks live and cannot be saved.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" leading={<Zap size={15} />} disabled={chosen.length === 0 || documents.length === 0} onClick={start}>{offline ? "Save" : "Prepare"} {documents.length * chosen.length} {documents.length * chosen.length === 1 ? "reading" : "readings"}</Button>
      </div>
    </>
  );
}

/** Readings being made or saved lead the queue, then those waiting, then finished ones. */
const queueRank = (job: PreparationJob) => job.status === "preparing" || job.status === "saving" ? 0 : job.status === "queued" ? 1 : 2;

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** How far the step a reading is on has got, as a bar shows it: null while it can't be counted, and no bar while it only waits. */
function stepProgress(job: PreparationJob | undefined): { key: string; done: number; total: number; text: string } | null | undefined {
  if (!job) return undefined;
  if (job.step && job.step.total > 0) {
    const { done, total } = job.step;
    return { key: `${job.id}:${job.status}:step:${total}`, done, total, text: job.status === "saving" ? `${done} of ${plural(total, "passage")} saved` : `${done} of ${total}` };
  }
  if (job.status === "preparing" && job.total > 0) return { key: `${job.id}:passages:${job.total}`, done: job.done, total: job.total, text: `${job.done} of ${plural(job.total, "passage")}` };
  // Waiting its turn, or for the server to answer again, is not progress.
  const waiting = !!job.message && /^(Waiting|Can.t reach)/.test(job.message);
  const working = !waiting && (job.status !== "queued" || !!job.message);
  return working ? null : undefined;
}

/** A rough time left for a step, from how fast it has gone since this dialog first saw it. */
function useTimeLeft(step: { key: string; done: number; total: number } | null | undefined): string | null {
  const seen = useRef<{ key: string; at: number; done: number } | null>(null);
  if (!step) return null;
  const now = Date.now();
  if (seen.current?.key !== step.key || step.done < seen.current.done) seen.current = { key: step.key, at: now, done: step.done };
  const moved = step.done - seen.current.done;
  const elapsed = now - seen.current.at;
  if (moved < 1 || elapsed < 5000 || step.done >= step.total) return null;
  const left = (elapsed / moved) * (step.total - step.done) / 1000;
  if (left < 60) return "less than a minute left";
  if (left < 3600) return `about ${Math.round(left / 60)} min left`;
  const hours = Math.floor(left / 3600), minutes = Math.round((left % 3600) / 60);
  return `about ${hours} h${minutes ? ` ${minutes} min` : ""} left`;
}

/** What one voice has prepared for one document, and the controls to move it through the queue. */
export function PreparationDetails({ it, reading, defaultVoice, onClose, onChooseVoices, onSaveAudio }: { it: LibraryItem; reading: Reading; defaultVoice: string; onClose: () => void; onChooseVoices: (deviceVoice?: string) => void; /** Save the document's audio to a file */ onSaveAudio?: () => void }) {
  const jobs = usePreparation((s) => s.jobs);
  const openaiModel = useSettings((s) => s.openaiModel);
  const voices = useVoices((s) => s.voices);
  const [moving, setMoving] = useState<"next" | "now" | null>(null);
  const mine = jobs.filter((job) => sameReading(job, reading, openaiModel));
  const job = mine.find(isPreparing);
  const last = job ? undefined : mine[mine.length - 1];
  const saved = it.prepared.find((v) => v.voiceId === reading.voiceId && v.engine === reading.engine);
  const known = voices.find((v) => v.id === reading.voiceId && v.engine === reading.engine);
  const voice = job?.voice ?? known ?? saved ?? last?.voice ?? getVoice(reading.voiceId);
  const stepSaved = job?.status === "saving" && job.step?.total ? job.step.done / job.step.total : 0;
  const savedPercent = Math.floor(Math.max(saved?.stored ?? 0, stepSaved) * 100);
  const serverReady = (saved?.server ?? 0) === 1 || (last?.status === "ready" && !last.saveToDevice && !last.message && preparesOnServer(reading.engine));
  const title = catalogue(it.rec).title;
  const server = !!job && (!!job.serverId || preparesOnServer(job.voice.engine));
  // Readings this device has not handed over yet wait in its own queue, in order.
  const localAhead = job && !job.serverId ? jobs.slice(0, jobs.indexOf(job)).filter((other) => other.status === "queued" && !other.serverId && providerFor(other) === providerFor(job)).length : 0;
  const ahead = job?.status !== "queued" ? undefined : job.serverId ? job.ahead : localAhead;
  const machine = job?.worker ?? job?.waitingFor;
  const fraction = job ? Math.max(job.total > 0 ? job.done / job.total : 0, saved?.fraction ?? 0) : saved?.fraction ?? (last?.status === "ready" ? 1 : 0);

  const status = job
    ? job.message ?? (job.status === "queued" ? `Queued · waiting for ${job.waitingFor ?? (server ? "a free machine" : "its turn")}`
      : job.status === "saving" ? "Saving audio on this device" : `Preparing${job.worker ? ` on ${job.worker}` : ""}`)
    : last?.status === "error" ? last.message || "Preparation failed"
    : serverReady ? "Prepared on the server"
    : savedPercent >= 100 ? "Prepared"
    : last?.status === "cancelled" ? "Cancelled · saved audio kept"
    : last?.status === "ready" ? last.message ?? (last.remote ? "Prepared on the server" : "Prepared")
    : savedPercent > 0 ? "Partly prepared" : "Not prepared";
  const queue = ahead === undefined ? null
    : `${ahead === 0 ? (job?.busy ? "Next, after the reading in progress" : "Next in line") : `${plural(ahead, "reading")} ahead`}${job?.prioritized ? " · moved to the front" : ""}`;
  const counted = job ?? (last && last.total > 0 ? last : undefined);
  const queuedAt = (job ?? last)?.createdAt;
  const step = stepProgress(job);
  const timeLeft = useTimeLeft(step);
  const stepPercent = step ? Math.floor((step.done / step.total) * 100) : 0;
  // A chapter answers for its book too: how much of the whole this voice has prepared.
  const library = useLibrary((s) => s.items);
  const bookId = it.rec.book?.id;
  const chapters = useMemo(() => bookId ? library.filter((other) => other.rec.book?.id === bookId) : [], [library, bookId]);
  const shelf = useShelfPreparation(chapters).find((tally) => tally.voice.voiceId === reading.voiceId && tally.voice.engine === reading.engine);
  const { whole: wholeName, many } = partNames(it.rec.book);

  const move = async (now: boolean) => {
    if (!job) return;
    setMoving(now ? "now" : "next");
    try { await usePreparation.getState().prioritize(job.id, now); }
    catch (error) { toast(`Could not move this reading up. ${(error as Error).message}`); }
    finally { setMoving(null); }
  };
  const canPrepare = !job && !serverReady && !!known && preparesOnServer(known.engine) && !!baseFor(known.engine);
  const canSave = !job && savedPercent < 100 && !!known && known.engine !== LOCAL_ENGINE && !!baseFor(known.engine);
  const saveToDevice = () => {
    if (!known) return;
    if (isPaidEngine(known.engine)) return onChooseVoices(known.id);
    usePreparation.getState().enqueue([it.rec], [known], "device");
  };
  const prepare = () => {
    usePreparation.getState().enqueue([it.rec], [known!]);
  };
  const row = "grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 py-2";
  return (
    <Dialog open onClose={onClose} title="Audio preparation" initialFocus="dialog" className="max-h-[calc(100dvh-48px)] overflow-y-auto">
      <div className="flex items-center gap-3">
        <ProgressRing value={fraction} size={36} label={`${voice.name}: ${Math.floor(fraction * 100)}%`} />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] text-fg"><VoiceServiceName source={voiceSource(voice)}>{voice.name}</VoiceServiceName></div>
          <div className="truncate text-[13px] text-fg2">{title}</div>
        </div>
      </div>
      {step !== undefined && (
        <div className="flex flex-col gap-1.5">
          <ProgressBar value={step ? step.done / step.total : null} label={step ? `${status}: ${stepPercent}%` : status} />
          <div className="flex justify-between gap-3 text-[12px] tabular-nums text-fg2">
            <span>{step ? <><span className="text-fg">{stepPercent}%</span> · {step.text}</> : "Working…"}</span>
            {timeLeft && <span>{timeLeft}</span>}
          </div>
        </div>
      )}
      <dl className="m-0 divide-y divide-line border-y border-line text-[13px]">
        <div className={row}>
          <dt className="text-fg2">Status</dt>
          <dd className={cn("m-0", last?.status === "error" && !job ? "text-danger" : job ? "text-accent" : "text-fg")}>{status}</dd>
        </div>
        {queue && <div className={row}><dt className="text-fg2">Queue</dt><dd className="m-0 text-fg">{queue}</dd></div>}
        {machine && <div className={row}><dt className="text-fg2">Machine</dt><dd className="m-0 text-fg">{machine}</dd></div>}
        {counted && counted.total > 0 && <div className={row}><dt className="text-fg2">Generated</dt><dd className="m-0 tabular-nums text-fg">{counted.done} of {plural(counted.total, "passage")}</dd></div>}
        {chapters.length > 1 && (
          <div className={row}>
            <dt className="text-fg2">Whole {wholeName}</dt>
            <dd className="m-0 flex min-w-0 items-center gap-2 tabular-nums text-fg">
              <ProgressRing value={shelf?.fraction ?? 0} size={16} stroke={1.75} label={`${voice.name}: ${shelf ? shelfLabel(shelf, it.rec.book) : `nothing of the ${wholeName} prepared`}`} />
              <span>{shelf ? shelfPercent(shelf) : 0}% prepared · {shelf?.complete ?? 0} of {chapters.length} {many}{shelf && shelf.busy > shelf.saving ? <span className="text-accent"> · preparing {shelf.busy - shelf.saving}</span> : null}</span>
              {shelf && shelf.saving > 0 && <span className="inline-flex items-center gap-1 text-accent"><SavingRing value={shelf.saved} size={14} label={`${Math.floor(shelf.saved * 100)}% of the ${wholeName} saved on this device`} />saving {shelf.saving}</span>}
            </dd>
          </div>
        )}
        <div className={row}><dt className="text-fg2">On this device</dt><dd className="m-0 tabular-nums text-fg">{savedPercent}% saved</dd></div>
        <div className={row}><dt className="text-fg2">Role</dt><dd className="m-0 text-fg">{(it.rec.voice ?? defaultVoice) === reading.voiceId ? "Reading voice" : "Extra prepared voice"}</dd></div>
        {queuedAt ? <div className={row}><dt className="text-fg2">Queued</dt><dd className="m-0 text-fg">{dateLabel(queuedAt)} at {new Date(queuedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</dd></div> : null}
      </dl>
      {(job || canPrepare || canSave) && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            {job?.status === "queued" && <Button leading={<ChevronsUp size={15} />} disabled={ahead === 0 || !!moving} loading={moving === "next"} onClick={() => void move(false)}>Prepare next</Button>}
            {job?.status === "queued" && job.serverId && <Button leading={<Zap size={15} />} disabled={!job.busy || !!moving} loading={moving === "now"} onClick={() => void move(true)}>Start now</Button>}
            {canSave && <Button leading={<Download size={15} />} onClick={saveToDevice}>Save to this device</Button>}
            {job && <Button variant="danger" onClick={() => usePreparation.getState().cancel(job.id)}>{job.saveToDevice ? "Cancel save" : "Cancel preparation"}</Button>}
            {canPrepare && <Button variant="primary" leading={<Zap size={15} />} onClick={prepare}>{last?.status === "error" ? "Try again" : (saved?.server ?? 0) > 0 ? "Finish preparing" : "Prepare audio"}</Button>}
          </div>
          {job?.status === "queued" && (
            <p className="m-0 text-[12px] text-fg2">
              {job.serverId
                ? job.busy ? `Prepare next moves this ahead of the other waiting readings. Start now also pauses the reading ${machine ?? "its machine"} is preparing after its current passage; that one resumes afterwards.`
                  : "Nothing is being prepared on its machine, so this starts as soon as the machine answers."
                : "Prepare next moves this ahead of the other readings waiting on this device."}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <div className="-ml-3 flex flex-wrap gap-1">
          <Button variant="ghost" onClick={() => onChooseVoices()}>More voices…</Button>
          {onSaveAudio && savedPercent > 0 && <Button variant="ghost" onClick={onSaveAudio}>Save audio…</Button>}
        </div>
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}

/** Space the readings still to be made would take on this device, each and together, once downloaded. */
function useSpaceNeeded(jobs: PreparationJob[]) {
  const device = useDeviceAudio(jobs.some((job) => job.saveToDevice && isPreparing(job)));
  const items = useLibrary((s) => s.items);
  return useMemo(() => {
    if (!device) return null;
    const recs = new Map(items.map((it) => [it.rec.id, it.rec]));
    const byJob = new Map<string, number>();
    let total = 0;
    for (const job of jobs) {
      const rec = job.saveToDevice && isPreparing(job) ? recs.get(job.docId) : undefined;
      if (!rec) continue;
      const prefix = cacheKeyPrefix({ voice: job.voice.id, engine: job.voice.engine, openaiModel: job.openaiModel });
      const bytes = remainingBytes(planReading(rec), job.voice.id === JAMAICAN_PATOIS_VOICE_ID, prefix, device.saved, device.rates);
      byJob.set(job.id, bytes);
      total += bytes;
    }
    return { byJob, total, used: device.usedBytes, limit: device.limitBytes };
  }, [device, items, jobs]);
}

/** For each reading being copied onto this device, 0..1 of it stored here: the save under way counts each passage as it lands. */
function useStoredOnDevice(jobs: PreparationJob[]) {
  const items = useLibrary((s) => s.items);
  return useMemo(() => {
    const recs = new Map(items.map((it) => [it.rec.id, it]));
    const out = new Map<string, number>();
    for (const job of jobs) {
      if (job.status !== "saving") continue;
      const voice = recs.get(job.docId)?.prepared.find((v) => v.voiceId === job.voice.id && v.engine === job.voice.engine);
      const step = job.step && job.step.total > 0 ? job.step.done / job.step.total : 0;
      out.set(job.id, Math.min(1, Math.max(voice?.stored ?? 0, step)));
    }
    return out;
  }, [items, jobs]);
}

/** The books whose chapters are in the queue, each with how much of the whole the voice has prepared so far. */
function QueueBooks({ jobs }: { jobs: PreparationJob[] }) {
  const items = useLibrary((s) => s.items);
  const books = useMemo(() => {
    const recs = new Map(items.map((it) => [it.rec.id, it.rec]));
    const out = new Map<string, { book: NonNullable<LibraryItem["rec"]["book"]>; voices: Set<string> }>();
    for (const job of jobs) {
      const book = recs.get(job.docId)?.book;
      if (!book || !isPreparing(job)) continue;
      const entry = out.get(book.id) ?? out.set(book.id, { book, voices: new Set() }).get(book.id)!;
      entry.voices.add(`${job.voice.engine}:${job.voice.id}`);
    }
    return [...out.values()].map(({ book, voices }) => ({ book, voices, chapters: items.filter((it) => it.rec.book?.id === book.id) }));
  }, [items, jobs]);
  if (!books.length) return null;
  return (
    <ul className="m-0 list-none divide-y divide-line border-t border-line p-0" aria-label="Books being prepared">
      {books.map(({ book, voices, chapters }) => <QueueBook key={book.id} book={book} voices={voices} chapters={chapters} />)}
    </ul>
  );
}

function QueueBook({ book, voices, chapters }: { book: NonNullable<LibraryItem["rec"]["book"]>; voices: Set<string>; chapters: LibraryItem[] }) {
  // A book whose audio is all made has nothing left to prepare; its chapters' saves show in the rows below.
  const tallies = useShelfPreparation(chapters).filter((tally) => voices.has(`${tally.voice.engine}:${tally.voice.voiceId}`) && tally.complete < tally.chapters);
  if (!tallies.length) return null;
  return (
    <>
      {tallies.map((tally) => {
        const line = queueBookLine(tally, partNames(book));
        return (
        <li key={`${tally.voice.engine}:${tally.voice.voiceId}`} className="flex min-h-12 items-center gap-3 px-4 py-2 text-[12px]">
          {/* Once everything is made, the ring follows the saving onto this device instead. */}
          <ProgressRing value={line.ring} size={18} stroke={2} label={`${book.title} in ${tally.voice.name}: ${line.text}`} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] text-fg">{book.title}</div>
            <div className="flex min-w-0 items-center gap-1.5 text-fg2">
              <VoiceServiceName source={voiceSource(tally.voice)} className="shrink-0">{tally.voice.name}</VoiceServiceName>
              <span aria-hidden className="text-fg3">·</span>
              <span className="truncate tabular-nums">{line.text}</span>
            </div>
          </div>
        </li>
        );
      })}
    </>
  );
}

export function PreparationQueue({ onDetails }: { onDetails?: (reading: Reading) => void }) {
  const { jobs, cancel, cancelAll, dismissFinished, sharedError, sharing } = usePreparation();
  const space = useSpaceNeeded(jobs);
  const stored = useStoredOnDevice(jobs);
  if (!jobs.length && !sharedError && !sharing) return null;
  const pending = jobs.filter(isPreparing);
  const preparing = pending.filter((job) => job.status === "preparing").length;
  const saving = pending.filter((job) => job.status === "saving").length;
  const queued = pending.filter((job) => job.status === "queued").length;
  const finished = jobs.length - pending.length;
  // Display order only: the store's order still decides what starts next.
  const shown = [...jobs].sort((a, b) => queueRank(a) - queueRank(b));
  // The device keeps a limited amount of audio and removes the oldest past it.
  const room = !space || space.used + space.total <= space.limit ? null
    : space.total > space.limit ? `more than the ${formatBytes(space.limit)} this device keeps, so the first readings are removed before the last are saved`
    : `past the ${formatBytes(space.limit)} this device keeps, so older audio is removed to make room`;
  return (
    <div className="overflow-hidden rounded-card border border-line bg-bg2" role="region" aria-label="Audio preparation queue">
      {sharedError && <p className="m-0 border-b border-line px-4 py-2.5 text-[13px] text-fg2" role="status">Server audio status unavailable: {sharedError}</p>}
      {sharing > 0 && <p className="m-0 border-b border-line px-4 py-2.5 text-[13px] text-fg2" role="status">Sharing saved audio · {sharing} clips remaining. Keep this app open to finish.</p>}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-bg3 text-accent" aria-hidden><Zap size={14} /></span>
        <div className="min-w-0 flex-1">
          <span className="block text-sm font-medium" role="status">{pending.length ? (preparing || queued ? `Preparing audio · ${preparing} active${queued ? ` · ${queued} queued` : ""}${saving ? ` · ${saving} saving` : ""}` : `Saving audio on this device · ${saving} ${saving === 1 ? "reading" : "readings"}`) : "Audio preparation finished"}</span>
          {pending.length > 0 && space && space.total > 0 && (
            <span className="block text-[12px] text-fg2">
              ≈{formatBytes(space.total)} to save on this device{room && <span className="text-danger"> · {room}</span>}
            </span>
          )}
        </div>
        {pending.length > 0 && <Button size="sm" onClick={cancelAll}>Cancel all</Button>}
        {finished > 0 && <Button size="sm" variant="ghost" onClick={dismissFinished}>Clear finished</Button>}
      </div>
      <QueueBooks jobs={jobs} />
      {jobs.length > 0 && (
        <ul className="m-0 max-h-64 list-none divide-y divide-line overflow-y-auto border-t border-line p-0">
          {shown.map((job) => (
            <li key={job.id} className="flex min-h-12 items-center gap-3 px-4 py-2 text-[12px]">
              {job.status === "saving"
                ? <span className="shrink-0" title="Saved on this device"><ProgressRing value={stored.get(job.id) ?? 0} size={18} stroke={2} label={`${job.title}: ${Math.floor((stored.get(job.id) ?? 0) * 100)}% saved on this device`} /></span>
                : <span aria-hidden className="shrink-0"><ProgressRing value={job.status === "ready" ? 1 : job.total > 0 ? job.done / job.total : 0} size={18} stroke={2} /></span>}
              <button type="button" disabled={!onDetails} title="Preparation details" aria-haspopup="dialog" onClick={() => onDetails?.({ docId: job.docId, voiceId: job.voice.id, engine: job.voice.engine })} className="block min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left text-[12px] disabled:cursor-default">
                <div className="truncate text-[13px] text-fg">{job.title}</div>
                <div className="flex min-w-0 items-center gap-1.5 text-fg2">
                  <VoiceServiceName source={voiceSource(job.voice)} className="shrink-0">{job.voice.name}</VoiceServiceName>
                  <span aria-hidden className="text-fg3">·</span>
                  <span className={cn("truncate", job.status === "error" && "text-danger", job.status === "preparing" && "text-accent")}>
                    {job.status === "preparing" ? job.message ?? `Preparing${job.worker ? ` on ${job.worker}` : ""} · ${job.done}/${job.total} passages` : job.status === "saving" ? `${Math.floor((stored.get(job.id) ?? 0) * 100)}% saved · ${job.message ?? "Saving audio on this device"}` : job.status === "ready" ? job.message ?? (job.saveToDevice ? "Saved on this device" : "Prepared on the server") : job.status === "error" ? job.message : job.status === "cancelled" ? "Cancelled · saved audio kept" : job.message ?? `Queued · waiting for ${job.waitingFor ?? "a free machine"}`}
                  </span>
                </div>
              </button>
              {!!space?.byJob.get(job.id) && (
                <span className="shrink-0 tabular-nums text-fg2" title="Estimated space on this device">≈{formatBytes(space.byJob.get(job.id)!)}<span className="sr-only"> to save on this device</span></span>
              )}
              {isPreparing(job) && <Button variant="ghost" size="sm" aria-label={`Cancel ${job.title} in ${job.voice.name}`} onClick={() => cancel(job.id)}>Cancel</Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
