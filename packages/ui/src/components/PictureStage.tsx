import { useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "../lib/cn";

type Point = { x: number; y: number };
const center = { x: 0, y: 0 };
const fit = { ...center, scale: 1 };
const maxScale = 4;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function localPoint(frame: HTMLElement, { clientX, clientY }: Pick<MouseEvent, "clientX" | "clientY">): Point {
  const rect = frame.getBoundingClientRect();
  return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
}

interface Props {
  children: ReactNode;
  buttonClass: string;
  onStep: (direction: number) => void;
  onClose: () => void;
  keyHandler: Ref<(key: string) => boolean>;
}

export function PictureStage({ children, buttonClass, onStep, onClose, keyHandler }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(fit);
  const pointers = useRef(new Map<number, Point>());
  const press = useRef<{ start: Point; onPicture: boolean; moved: boolean } | null>(null);

  // Coordinates are relative to the stage center. Keep the same point on the picture
  // under the pointer(s) as they move, stopping at the edges of the magnified picture.
  function move(factor: number, from = center, to = from) {
    const frame = stage.current, content = picture.current;
    if (!frame || !content) return;
    const width = frame.clientWidth, height = frame.clientHeight;
    const imageWidth = content.offsetWidth, imageHeight = content.offsetHeight;
    setView(previous => {
      const scale = clamp(previous.scale * factor, 1, maxScale);
      if (scale === 1) return fit;
      const ratio = scale / previous.scale;
      const limitX = Math.max(0, (imageWidth * scale - width) / 2);
      const limitY = Math.max(0, (imageHeight * scale - height) / 2);
      return {
        scale,
        x: clamp(to.x + (previous.x - from.x) * ratio, -limitX, limitX),
        y: clamp(to.y + (previous.y - from.y) * ratio, -limitY, limitY),
      };
    });
  }

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => move(1));
    const frame = stage.current!;
    observer.observe(frame);
    observer.observe(picture.current!);
    // Desktop browsers deliver a trackpad pinch as a Ctrl-wheel gesture.
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? frame.clientHeight : 1;
      move(Math.exp(-event.deltaY * unit * 0.01), localPoint(frame, event));
    };
    // iOS WebKit can still take a pinch for page zoom (cancelling the pointers) despite
    // touch-action: none, unless its own gesture events and multi-finger moves are cancelled.
    const gesture = (event: Event) => event.preventDefault();
    const touchMove = (event: TouchEvent) => {
      if (event.touches.length > 1) event.preventDefault();
    };
    frame.addEventListener("wheel", wheel, { passive: false });
    frame.addEventListener("touchmove", touchMove, { passive: false });
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) frame.addEventListener(type, gesture);
    return () => {
      observer.disconnect();
      frame.removeEventListener("wheel", wheel);
      frame.removeEventListener("touchmove", touchMove);
      for (const type of ["gesturestart", "gesturechange", "gestureend"]) frame.removeEventListener(type, gesture);
    };
  }, []);

  useImperativeHandle(keyHandler, () => key => {
    if (key === "+" || key === "=") move(2);
    else if (key === "-") move(0.5);
    else if (key === "0") setView(fit);
    else if (view.scale > 1 && key === "ArrowLeft") move(1, center, { x: 80, y: 0 });
    else if (view.scale > 1 && key === "ArrowRight") move(1, center, { x: -80, y: 0 });
    else if (view.scale > 1 && key === "ArrowUp") move(1, center, { x: 0, y: 80 });
    else if (view.scale > 1 && key === "ArrowDown") move(1, center, { x: 0, y: -80 });
    else return false;
    return true;
  });

  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const start = localPoint(event.currentTarget, event);
    const active = pointers.current;
    active.set(event.pointerId, start);
    press.current = active.size === 1 ? { start, onPicture: !!picture.current?.contains(event.target as Node), moved: false } : null;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current;
    const last = active.get(event.pointerId);
    if (!last) return;
    const next = localPoint(event.currentTarget, event);
    active.set(event.pointerId, next);
    if (active.size === 2) {
      const other = Array.from(active.entries()).find(([id]) => id !== event.pointerId)![1];
      const distance = (p: Point) => Math.hypot(p.x - other.x, p.y - other.y);
      const middle = (p: Point) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
      move(distance(next) / Math.max(1, distance(last)), middle(last), middle(next));
    } else if (active.size === 1) {
      const tap = press.current;
      if (tap && Math.hypot(next.x - tap.start.x, next.y - tap.start.y) >= 6) tap.moved = true;
      if (view.scale > 1) move(1, last, next);
    }
  }

  function up(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    const tap = press.current;
    press.current = null;
    if (!tap) return;
    const end = localPoint(event.currentTarget, event);
    const dx = end.x - tap.start.x, dy = end.y - tap.start.y;
    if (view.scale === 1 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) onStep(dx < 0 ? 1 : -1);
    else if (!tap.moved && Math.hypot(dx, dy) < 6) {
      if (!tap.onPicture) onClose();
      else if (view.scale > 1) setView(fit);
      else move(2, end);
    }
  }

  function forget(event: PointerEvent<HTMLDivElement>) {
    if (pointers.current.delete(event.pointerId)) press.current = null;
  }

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col items-center gap-2 py-2">
      <div
        ref={stage}
        data-viewer-stage
        className={cn("grid min-h-0 w-full flex-1 touch-none select-none place-items-center overflow-hidden", view.scale > 1 && "cursor-grab active:cursor-grabbing")}
        style={{ containerType: "size", WebkitTouchCallout: "none" }}
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={up}
        onPointerCancel={forget}
        onLostPointerCapture={forget}
        onDragStart={event => event.preventDefault()}
      >
        <div ref={picture} className={cn("w-fit", view.scale === 1 && "cursor-zoom-in")} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          {children}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" aria-label="Zoom out" title="Zoom out (−)" disabled={view.scale === 1} className={cn(buttonClass, "disabled:opacity-40")} onClick={() => move(0.5)}>
          <ZoomOut size={18} />
        </button>
        <output aria-label="Image zoom" className="w-12 text-center font-mono text-[12px] tabular-nums">{Math.round(view.scale * 100)}%</output>
        <button type="button" aria-label="Zoom in" title="Zoom in (+)" disabled={view.scale === maxScale} className={cn(buttonClass, "disabled:opacity-40")} onClick={() => move(2)}>
          <ZoomIn size={18} />
        </button>
      </div>
    </div>
  );
}
