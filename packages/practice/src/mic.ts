/**
 * The microphone, as a resource a Foldkit Model holds open while it is recording.
 *
 * `openMic` asks for the microphone and starts a take. The handle it returns closes the take
 * into a playable file, reads the input level and the raw samples so far, and lets the
 * microphone go. The runtime opens one when the Model's `mic` leaves Idle and closes it when
 * it returns there, so no path can leave the microphone on.
 */
import { Effect } from "effect";
import { ManagedResource } from "foldkit";

/** Raw samples of the take in progress. */
export interface Samples { samples: Float32Array; sampleRate: number }

export interface MicHandle {
  take: number;
  /** Stop the take and hand back its recording, or null when nothing was recorded. */
  finish: () => Promise<File | null>;
  /** Throw the take away and let the microphone go. */
  close: () => void;
  /** The take so far from `seconds` in, or null when nothing has been captured. */
  samplesSince: (seconds: number) => Samples | null;
  /** The input level now, 0 to 1. Always 0 without a meter. */
  level: () => number;
  /** Told when the recorder fails mid-take. Returns how to stop listening. */
  onError: (listener: () => void) => () => void;
}

export interface MicOptions {
  take: number;
  /** Measure the input level, for the wave of bars. */
  meter: boolean;
  /** Also keep the take's raw samples as it is recorded, for the live coach. */
  capture: boolean;
}

const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

export async function openMic({ take, meter, capture }: MicOptions, signal: AbortSignal): Promise<MicHandle> {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("Microphone recording needs a supported browser and HTTPS.");
  const media = await navigator.mediaDevices.getUserMedia({ audio: true });
  const stopTracks = () => media.getTracks().forEach((track) => track.stop());
  // The reader moved on while the browser was asking for permission.
  if (signal.aborted) { stopTracks(); throw new Error("Recording was cancelled."); }

  let context: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  const pcm = { chunks: [] as Float32Array[], length: 0, sampleRate: 0 };
  const closeContext = () => { void context?.close().catch(() => undefined); context = null; analyser = null; };
  const errorListeners = new Set<() => void>();
  let closed = false;

  try {
    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onerror = () => { recorder.onstop = null; stopTracks(); closeContext(); for (const listener of errorListeners) listener(); };
    recorder.start();

    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if ((meter || capture) && Context) {
      try {
        context = new Context();
        analyser = context.createAnalyser();
        analyser.fftSize = 512;
        const source = context.createMediaStreamSource(media);
        source.connect(analyser);
        if (capture) {
          // A script processor only runs while it leads to the output; the gain keeps it silent.
          const tap = context.createScriptProcessor(4096, 1, 1);
          const mute = context.createGain();
          mute.gain.value = 0;
          pcm.sampleRate = context.sampleRate;
          tap.onaudioprocess = (event) => {
            const block = new Float32Array(event.inputBuffer.getChannelData(0));
            pcm.chunks.push(block);
            pcm.length += block.length;
          };
          source.connect(tap); tap.connect(mute); mute.connect(context.destination);
        }
      } catch { closeContext(); }
    }
    const data = new Uint8Array(512);

    return {
      take,
      finish: () => new Promise<File | null>((resolve) => {
        if (closed || recorder.state !== "recording") return resolve(null);
        recorder.onstop = () => {
          stopTracks();
          closeContext();
          const type = recorder.mimeType || "audio/webm";
          const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
          resolve(!closed && chunks.length ? new File(chunks, `recording.${ext}`, { type }) : null);
        };
        recorder.stop();
      }),
      close: () => {
        closed = true;
        if (recorder.state === "recording") recorder.stop();
        stopTracks();
        closeContext();
      },
      samplesSince: (seconds) => {
        const { chunks: blocks, length, sampleRate } = pcm;
        if (!sampleRate || !length) return null;
        const from = Math.min(length, Math.max(0, Math.round(seconds * sampleRate)));
        const samples = new Float32Array(length - from);
        let at = 0;
        for (const block of blocks) {
          const start = Math.max(0, from - at);
          if (start < block.length) samples.set(start ? block.subarray(start) : block, Math.max(0, at - from));
          at += block.length;
        }
        return { samples, sampleRate };
      },
      level: () => {
        if (!meter || !analyser) return 0;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        return Math.min(1, Math.sqrt(sum / data.length) * 4);
      },
      onError: (listener) => { errorListeners.add(listener); return () => { errorListeners.delete(listener); }; },
    };
  } catch (error) {
    stopTracks();
    closeContext();
    throw error;
  }
}

/** The open microphone. Commands and Subscriptions that use it name it in their requirements. */
export const Mic = ManagedResource.tag<MicHandle>()("Mic");
export type MicService = ManagedResource.ServiceOf<typeof Mic>;

export const acquireMic = (options: MicOptions) =>
  Effect.tryPromise({ try: (signal) => openMic(options, signal), catch: (error) => (error instanceof Error ? error.message : "Microphone unavailable.") });

export const releaseMic = (handle: MicHandle) => Effect.sync(() => handle.close());
