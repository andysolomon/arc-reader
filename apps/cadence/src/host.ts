import { configurePractice } from "@readaloud/practice/host";

/** Phonon's Easton, ReadAloud's default voice: quick to answer and clear at a learner's pace. */
const VOICE = "Easton";
const MODEL = "gradium/phonon-31m-en";

/**
 * Tell the practice engine where it runs. `api` is ReadAloud's API beside this page, wherever
 * it is served: /api at the tailnet address, /cadence/api at the public one.
 */
export function configureHost(api: string): void {
  configurePractice({
    api,
    synthesize: (text, signal) => ({
      lang: "en-US",
      clip: fetch(`${api}/phonon/v1/audio/speech`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "audio/mpeg, audio/*" },
        body: JSON.stringify({ model: MODEL, input: text, voice: VOICE, response_format: "mp3", speed: 1 }),
        signal,
      }).then(async (response) => {
        const audio = response.ok ? await response.blob() : null;
        // No usable clip: the browser's own voice says it instead.
        return { audio: audio && audio.size > 0 && (!audio.type || audio.type.startsWith("audio/") || audio.type === "application/octet-stream") ? audio : null };
      }, (error: unknown) => {
        if (signal?.aborted) throw error;
        return { audio: null };
      }),
    }),
  });
}
