import { useState, type CSSProperties } from "react";
import { Expand } from "lucide-react";
import { cn } from "@readaloud/ui";
import type { CoverEntry, CoverHold } from "../lib/coverProtocol";

/**
 * A cover: the title set in type over art drawn for it. The art has no lettering of its own,
 * so the words are always spelled as the document spells them. The page is its own paper,
 * the same in every theme, as a book's cover is.
 */

const PAPER = "#F8F8F2", INK = "#181916", COBALT = "#4050FF", QUIET = "#777971", RULE = "#D7D9D1";

/** A long title is set smaller, never cut mid-word; sizes are shares of the cover's width. */
function headlineSize(text: string, article: boolean): string {
  const n = text.length;
  const size = n <= 24 ? 11.5 : n <= 48 ? 9.2 : n <= 80 ? 7.4 : n <= 130 ? 6 : 5;
  return `${article ? size : size * 0.92}cqw`;
}

export interface CoverProps {
  cover: CoverEntry;
  /** Above the rule: the site or author for an article, the article's title for a section */
  eyebrow: string;
  /** Beside the rule at the foot */
  foot?: string;
  /** Why a queued cover is not being drawn, when it is waiting on more than its turn */
  held?: CoverHold;
  onRetry?: () => void;
  /** Opens the cover full screen; offered once the art is in */
  onOpen?: () => void;
  className?: string;
  style?: CSSProperties;
}

/** What the foot says of a cover with no art yet. */
function waitingWords(status: CoverEntry["status"], held: CoverHold | undefined): { foot: string; spoken: string } {
  if (status === "generating") return { foot: "Drawing…", spoken: "is being drawn" };
  if (held === "credits") return { foot: "Paused · no credits", spoken: "is waiting: the image service is out of credits" };
  if (held === "limit") return { foot: "Paused · daily limit", spoken: "is waiting: today's limit on new covers is reached" };
  if (held === "key") return { foot: "Paused · no model key", spoken: "is waiting: the drawing service needs a valid login" };
  return { foot: "Cover queued", spoken: "is waiting to be drawn" };
}

export function Cover({ cover, eyebrow, foot, held, onRetry, onOpen, className, style }: CoverProps) {
  const [shown, setShown] = useState(false);
  const [broken, setBroken] = useState(false);
  const article = cover.kind === "article";
  const art = cover.status === "ready" && cover.url && !broken ? cover.url : null;
  const failed = cover.status === "failed" || broken;
  const waiting = waitingWords(cover.status, held);
  // The plotter: sweeping while the art is drawn, parked while it waits its turn, still while the queue is held.
  const plot = failed ? "off" : cover.status === "generating" ? "run" : held === "credits" || held === "limit" || held === "key" ? "held" : "wait";
  return (
    <figure
      data-cover={cover.kind}
      data-cover-status={broken ? "failed" : cover.status}
      className={cn("group/cover relative m-0 mx-auto w-full overflow-hidden rounded-[10px] font-sans shadow-[0_1px_2px_rgba(0,0,0,.18),0_10px_28px_-12px_rgba(0,0,0,.35)]", className)}
      // Isolated, so the art multiplies onto this page and never onto whatever theme is behind it.
      style={{ aspectRatio: "4 / 5", background: PAPER, color: INK, containerType: "inline-size", isolation: "isolate", ["--cover-ink" as string]: INK, ["--cover-quiet" as string]: QUIET, ["--cover-cobalt" as string]: COBALT, ...style }}
    >
      {/* The words are the page's own title or heading, which follows as text: a screen reader hears it there, and the art's description here. */}
      <div className="absolute inset-0 flex flex-col" style={{ padding: "6.5cqw 6.7cqw 5.2cqw" }}>
        <div aria-hidden className="flex items-center font-mono uppercase" style={{ gap: "2.4cqw", fontSize: "2.5cqw", letterSpacing: "0.16em", color: QUIET }}>
          <span className="shrink-0" style={{ width: "2.2cqw", height: "2.2cqw", background: COBALT }} />
          <span className="min-w-0 truncate">{eyebrow}</span>
        </div>
        <div style={{ height: 1, background: RULE, margin: "2.6cqw 0 4.4cqw" }} />
        <p aria-hidden className="m-0 [overflow-wrap:anywhere] [text-wrap:balance]" style={{ fontSize: headlineSize(cover.heading, article), fontWeight: 800, lineHeight: 1.02, letterSpacing: "-0.035em", display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 6, overflow: "hidden" }}>
          {cover.heading}
        </p>
        <div className="relative min-h-0 flex-1" style={{ marginTop: "3cqw" }}>
          {art ? (
            <img
              src={art} alt={cover.alt} decoding="async" loading="lazy" onLoad={() => setShown(true)} onError={() => setBroken(true)}
              className={cn("cover-art absolute inset-0 size-full object-contain object-bottom transition-opacity duration-500 motion-reduce:transition-none", shown ? "opacity-100" : "opacity-0")}
            />
          ) : (
            <div aria-hidden data-plot={plot} className="cover-plot">
              <i className="cover-plot-grid" />
              {plot === "run" && <><i className="cover-plot-tone" /><i className="cover-plot-tone cover-plot-tone-deep" /></>}
              {plot !== "off" && <i className="cover-plot-head" />}
            </div>
          )}
        </div>
        <div style={{ height: 1, background: RULE, margin: "2.6cqw 0 2.4cqw" }} />
        <div aria-hidden className="flex items-center justify-between font-mono uppercase" style={{ gap: "3cqw", fontSize: "2.3cqw", letterSpacing: "0.14em", color: QUIET }}>
          <span className="min-w-0 truncate">{foot}</span>
          <span className="shrink-0">{failed ? "No cover art" : art ? (article ? "Article" : "Section") : waiting.foot}</span>
        </div>
      </div>
      {!art && <figcaption className="sr-only">{failed ? `The cover for ${cover.heading} could not be drawn.` : `The cover for ${cover.heading} ${waiting.spoken}.`}</figcaption>}
      {art && onOpen && (
        <button
          type="button" onClick={onOpen} aria-label={`View the cover for ${cover.heading} full screen`}
          className="absolute inset-0 cursor-zoom-in rounded-[10px] border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#4050FF]"
        >
          <span aria-hidden className="absolute right-[3.4cqw] top-[3.4cqw] grid place-items-center rounded-full opacity-0 transition-opacity duration-fast group-focus-within/cover:opacity-100 [@media(hover:hover)]:group-hover/cover:opacity-100" style={{ width: "9cqw", height: "9cqw", minWidth: 26, minHeight: 26, background: PAPER, color: INK, boxShadow: `0 0 0 1px ${RULE}` }}>
            <Expand size={14} strokeWidth={1.75} />
          </span>
        </button>
      )}
      {failed && onRetry && (
        <button
          type="button" onClick={onRetry}
          className="absolute left-1/2 top-[62%] -translate-x-1/2 rounded-pill border px-3.5 py-1.5 text-[12px] font-medium"
          style={{ background: PAPER, color: INK, borderColor: INK }}
        >
          Draw again
        </button>
      )}
    </figure>
  );
}

/** The art alone, small: what stands for a document in a list. */
export function CoverThumb({ url, className }: { url: string; className?: string }) {
  return (
    <span data-cover-thumb className={cn("relative block w-9 shrink-0 overflow-hidden rounded-[5px] ring-1 ring-line", className)} style={{ aspectRatio: "4 / 5", background: PAPER }}>
      <span aria-hidden className="absolute left-[3px] top-[3px] size-[3px]" style={{ background: COBALT }} />
      <img src={url} alt="" loading="lazy" decoding="async" className="cover-art absolute inset-x-0 bottom-0 w-full object-contain" />
    </span>
  );
}
