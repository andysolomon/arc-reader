/**
 * The storage figures Storage shows and decides with, re-exported from the app's pure helpers so
 * `update` and the view share one import.
 */
import { AUDIO_LIMIT_CHOICES, audioLimitChoicesFor, audioLimitFor, mostAudioFor } from "../../lib/audioLimit";
import { AUDIO_CACHE_ROOM } from "../../lib/db";
import { formatBytes } from "../../lib/storage";

export const audioLimitChoices = (allowed: number | undefined): ReadonlyArray<number | string> => audioLimitChoicesFor(allowed);
export const limitFor = (allowed: number | undefined, choice: number | string) => audioLimitFor(allowed, (AUDIO_LIMIT_CHOICES as ReadonlyArray<number | string>).includes(choice) ? choice as never : 1);
export const mostFor = (allowed: number | undefined) => mostAudioFor(allowed);
/** Making room for more audio stops at this share of the limit. */
export { AUDIO_CACHE_ROOM, formatBytes };
