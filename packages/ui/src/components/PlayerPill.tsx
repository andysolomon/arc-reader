import { cn } from "../lib/cn";
import { PlayerCloseButton, PlayerControls, type PlayerProps } from "./PlayerControls";

/** Floating listening dock with a quiet title row above the controls. */
export function PlayerPill(p: PlayerProps) {
  return (
    <div className={cn("pointer-events-none absolute inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-10 flex justify-center px-6 animate-rise-slow", p.className)}>
      <div
        role="region"
        aria-label="Player"
        className="pointer-events-auto w-full max-w-pillmax min-w-0 rounded-[24px] border border-line bg-bg2 p-3 shadow-overlay backdrop-blur-xl"
      >
        {(p.title || p.onClose) && <div className="mb-2 flex min-w-0 items-center gap-2 border-b border-line pl-3 text-[11px] text-fg2">
          {p.title && <span className="min-w-0 flex-1 truncate text-fg">{p.title}</span>}
          {p.title && <span className="shrink-0">{p.voice.name}</span>}
          {!p.title && <span className="flex-1" />}
          {p.onClose && <PlayerCloseButton onClose={p.onClose} size={32} className="mr-1" />}
        </div>}
        <div className="flex min-w-0 items-center gap-1.5"><PlayerControls {...p} /></div>
      </div>
    </div>
  );
}
