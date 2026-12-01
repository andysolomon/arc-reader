/** What /api/covers answers with. The app holds these as it gets them; the server checks its own copies. */

/** `blocked`: nothing under the heading to draw from, so no art is made up for it. */
export type CoverStatus = "queued" | "generating" | "ready" | "failed" | "blocked";

/**
 * Why queued covers are not being drawn: the day's limit on new art is reached, the drawing
 * service's account is out of credits or has no key, or it is over its rate for the moment.
 */
export type CoverHold = "limit" | "credits" | "busy" | "key";

export interface CoverEntry {
  key: string;
  kind: "article" | "section";
  /** The article's title, or the heading as written */
  heading: string;
  /** Headings from the outermost section down to this one */
  path: string[];
  level: number;
  /** Which of the document's headings this is, from 0; -1 for the article */
  ordinal: number;
  parent: string;
  status: CoverStatus;
  /** The art, once it is ready: a picture with no lettering, set under the title by the app */
  url?: string;
  alt: string;
  error?: string;
  updated: number;
}

export interface DocCovers {
  docId: string;
  style: string;
  /** Headings in the text these covers were made from, so the Reader can tell a rewrite apart */
  headings: number;
  /** Set while this document's queued covers wait on something other than their turn */
  held?: CoverHold;
  covers: CoverEntry[];
}

/** One line per document for the Library: its article cover, and how its sections are coming on. */
export interface CoverSummary {
  status: CoverStatus;
  url?: string;
  pending: number;
  failed: number;
}

export interface CoverLibrary {
  /** The server has a key to draw with and covers are switched on */
  configured: boolean;
  /** Nothing is being drawn though covers are queued; `held` says why */
  paused: boolean;
  held?: CoverHold;
  docs: Record<string, CoverSummary>;
}
