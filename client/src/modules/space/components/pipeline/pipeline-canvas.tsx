"use client";

import { cn } from "cn";
import {
  Hand,
  Maximize,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  Undo2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export type Viewport = { x: number; y: number; z: number };
export type CanvasTool = "select" | "hand";

const MIN_Z = 0.25;
const MAX_Z = 2;
const GRID = 22;
const TOP_OFFSET = 96;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/**
 * Infinite, pannable + zoomable canvas for the agent pipeline.
 * Pan: drag empty space, hand tool, hold Space, or scroll.
 * Zoom: Ctrl/Cmd + wheel (or trackpad pinch), toolbar, +/- keys, 0 to reset.
 */
export type CanvasHandle = { fit: () => void };

const FIT_MIN_Z = 0.1;
const FIT_PAD = 72;

export function PipelineCanvas({
  children,
  handleRef,
}: {
  children?: React.ReactNode;
  /** Filled with `{ fit }`: scales and centers the content so all of it is visible. Never zooms in past 100%. */
  handleRef?: React.MutableRefObject<CanvasHandle | null>;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [vp, setVp] = useState<Viewport>({ x: 0, y: TOP_OFFSET, z: 1 });
  const [ready, setReady] = useState(false);
  const [tool, setTool] = useState<CanvasTool>("select");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [animate, setAnimate] = useState(false);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(
    null,
  );

  const center = useCallback((z = 1): Viewport => {
    const w = rootRef.current?.clientWidth ?? 0;
    return { x: w / 2, y: TOP_OFFSET, z };
  }, []);

  // Center the world origin horizontally on mount.
  useEffect(() => {
    setVp(center());
    setReady(true);
  }, [center]);

  const animateTo = useCallback(
    (next: Viewport | ((v: Viewport) => Viewport)) => {
      setAnimate(true);
      setVp(next);
      window.setTimeout(() => setAnimate(false), 220);
    },
    [],
  );

  // Zoom keeping the given screen point (relative to canvas) fixed.
  const zoomAt = useCallback(
    (factor: number, sx: number, sy: number, smooth = false) => {
      const apply = (v: Viewport): Viewport => {
        const z = clamp(v.z * factor, MIN_Z, MAX_Z);
        const k = z / v.z;
        return { z, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k };
      };
      if (smooth) animateTo(apply);
      else setVp(apply);
    },
    [animateTo],
  );

  const zoomCenter = useCallback(
    (factor: number) => {
      const el = rootRef.current;
      if (!el) return;
      zoomAt(factor, el.clientWidth / 2, el.clientHeight / 2, true);
    },
    [zoomAt],
  );

  const resetView = useCallback(() => animateTo(center()), [animateTo, center]);

  const fit = useCallback(() => {
    const root = rootRef.current;
    const content = contentRef.current;
    if (!root || !content) return;
    const w = content.offsetWidth;
    const h = content.offsetHeight;
    if (!w || !h) return;
    const z = clamp(Math.min((root.clientWidth - FIT_PAD * 2) / w, (root.clientHeight - FIT_PAD * 2) / h), FIT_MIN_Z, 1);
    // The content is centered on x = 0 of the world, so the world origin goes to the middle of the screen
    animateTo({ z, x: root.clientWidth / 2, y: Math.max(FIT_PAD / 2, (root.clientHeight - h * z) / 2) });
  }, [animateTo]);

  useEffect(() => {
    if (handleRef) handleRef.current = { fit };
    return () => {
      if (handleRef) handleRef.current = null;
    };
  }, [fit, handleRef]);

  // Wheel: must be non-passive to prevent browser zoom / page scroll.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        zoomAt(
          Math.exp(-e.deltaY * 0.01),
          e.clientX - r.left,
          e.clientY - r.top,
        );
      } else {
        setVp((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // Keyboard shortcuts.
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        setSpaceHeld(true);
      } else if (e.key === "v" || e.key === "V") setTool("select");
      else if (e.key === "h" || e.key === "H") setTool("hand");
      else if (e.key === "=" || e.key === "+") zoomCenter(1.2);
      else if (e.key === "-" || e.key === "_") zoomCenter(1 / 1.2);
      else if (e.key === "0") resetView();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceHeld(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [zoomCenter, resetView]);

  const panMode = tool === "hand" || spaceHeld;

  const onPointerDown = (e: React.PointerEvent) => {
    // toolbar / zoom readout clicks must reach their buttons (pointer capture would swallow them)
    if ((e.target as HTMLElement).closest("[data-canvas-ui]")) return;
    // Middle mouse always pans; left pans in hand mode or on empty canvas.
    const onEmpty = !(e.target as HTMLElement).closest(
      "[data-canvas-node],[data-canvas-ui]",
    );
    if (e.button === 1 || (e.button === 0 && (panMode || onEmpty))) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      drag.current = { px: e.clientX, py: e.clientY, x: vp.x, y: vp.y };
      setDragging(true);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setVp((v) => ({
      ...v,
      x: d.x + e.clientX - d.px,
      y: d.y + e.clientY - d.py,
    }));
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  const gridSize = GRID * vp.z;

  return (
    <div
      ref={rootRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      className={cn(
        "relative h-full w-full touch-none select-none overflow-hidden bg-neutral-50 dark:bg-neutral-950",
        "[--dot:var(--color-neutral-300)] dark:[--dot:var(--color-neutral-800)]",
        dragging
          ? "cursor-grabbing"
          : panMode
            ? "cursor-grab"
            : "cursor-default",
      )}
      style={{
        backgroundImage:
          "radial-gradient(circle, var(--dot) 1.1px, transparent 1.2px)",
        backgroundSize: `${gridSize}px ${gridSize}px`,
        backgroundPosition: `${vp.x}px ${vp.y}px`,
      }}
    >
      {/* World */}
      <div
        className={cn(
          "absolute left-0 top-0 origin-top-left will-change-transform",
          animate && "transition-transform duration-200 ease-out",
          !ready && "opacity-0",
        )}
        style={{ transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.z})` }}
      >
        <div
          ref={contentRef}
          className={cn("w-max -translate-x-1/2", panMode && "pointer-events-none")}
        >
          {children}
        </div>
      </div>

      {/* Left floating toolbar */}
      <div
        data-canvas-ui
        className="absolute left-4 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-0.5 rounded-xl border border-border bg-white/95 p-1 shadow-sm backdrop-blur dark:bg-neutral-900/95"
      >
        <RailButton
          label="Select"
          kbd="V"
          active={tool === "select"}
          onClick={() => setTool("select")}
        >
          <MousePointer2 />
        </RailButton>
        <RailButton
          label="Hand"
          kbd="H"
          active={tool === "hand" || spaceHeld}
          onClick={() => setTool("hand")}
        >
          <Hand />
        </RailButton>
        <RailDivider />
        <RailButton
          label="Zoom in"
          kbd="+"
          onClick={() => zoomCenter(1.2)}
          disabled={vp.z >= MAX_Z}
        >
          <Plus />
        </RailButton>
        <RailButton
          label="Zoom out"
          kbd="-"
          onClick={() => zoomCenter(1 / 1.2)}
          disabled={vp.z <= MIN_Z}
        >
          <Minus />
        </RailButton>
        <RailButton label="Reset view" kbd="0" onClick={resetView}>
          <Maximize />
        </RailButton>
        <RailDivider />
        <RailButton label="Undo" kbd="Ctrl Z" disabled>
          <Undo2 />
        </RailButton>
        <RailButton label="Redo" kbd="Ctrl Y" disabled>
          <Redo2 />
        </RailButton>
      </div>

      {/* Zoom readout */}
      <button
        type="button"
        data-canvas-ui
        onClick={resetView}
        className="absolute bottom-4 left-4 z-10 rounded-md border border-border bg-white/95 px-2 py-1 font-mono text-[11px] tabular-nums text-muted-foreground shadow-xs hover:text-foreground dark:bg-neutral-900/95"
      >
        {Math.round(vp.z * 100)}%
      </button>
    </div>
  );
}

function RailDivider() {
  return <div className="mx-1.5 my-1 h-px bg-border" />;
}

function RailButton({
  label,
  kbd,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  kbd?: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={active}
            disabled={disabled}
            onClick={onClick}
            className={cn(
              "grid size-8 place-items-center rounded-lg text-neutral-600 transition-colors [&_svg]:size-4",
              "hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white",
              "disabled:pointer-events-none disabled:opacity-35",
              active &&
                "bg-neutral-900 text-white hover:bg-neutral-900 hover:text-white dark:bg-white dark:text-neutral-950 dark:hover:bg-white dark:hover:text-neutral-950",
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="right">
        {label}
        {kbd && <Kbd>{kbd}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

/** Empty pipeline shell shown in the world: an input slot and the end "+" slot. */
export function Connector({ short, horizontal }: { short?: boolean; horizontal?: boolean }) {
  const dot = "size-1.5 rounded-full bg-neutral-900 dark:bg-neutral-100";
  if (horizontal) {
    return (
      <div className={cn("flex items-center self-start", short ? "px-1" : "px-1.5")} style={{ marginTop: 28 }}>
        <span className={dot} />
        <span className={cn("border-t-2 border-dashed border-neutral-900 dark:border-neutral-100", short ? "w-5" : "w-8")} />
        <span className={dot} />
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col items-center", short ? "py-1" : "py-1.5")}>
      <span className={dot} />
      <span className={cn("border-l-2 border-dashed border-neutral-900 dark:border-neutral-100", short ? "h-5" : "h-8")} />
      <span className={dot} />
    </div>
  );
}
