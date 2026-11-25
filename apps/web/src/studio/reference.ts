/**
 * The "Words spoken in the sample" field of the tools that record a voice. A recording read from
 * the passage fills it with the passage's words, so VoiceStudio needn't transcribe it; words the
 * user typed are never overwritten; and an uploaded file clears a filled-in passage, since it
 * wasn't read from the script. Pure, so Clone and Re-record share it and tests check it alone.
 */

export interface Reference {
  /** What the field holds. */
  readonly reference: string;
  /** The passage it was filled in from, while it still holds it untouched; else empty. */
  readonly filled: string;
}

export const afterRecording = ({ reference, filled }: Reference, passage: string): Reference =>
  passage && (reference === filled || !reference.trim()) ? { reference: passage, filled: passage } : { reference, filled };

export const afterUpload = ({ reference, filled }: Reference): Reference =>
  ({ reference: filled && reference === filled ? "" : reference, filled: "" });

/** True while the field holds the passage as filled in. */
export const fromPassage = ({ reference, filled }: Reference) => !!filled && reference === filled;
