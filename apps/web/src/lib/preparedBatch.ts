/** A device reads one bounded batch of already-rendered passages at a time. */
export const PREPARED_BATCH_SIZE = 32;
/** An expired job and an older server without a batch route both return HTTP 404. */
export const EXPIRED_PREPARATION = "preparation_expired";

export interface PreparedBatchManifest {
  /** Number of requested indices examined, including device-only or expired clips. */
  count: number;
  clips: { index: number; key: string; duration?: string; words?: string; voiced?: number }[];
}

export interface PreparedClip {
  blob: Blob;
  duration?: string;
  words?: string;
  voiced?: number;
}
