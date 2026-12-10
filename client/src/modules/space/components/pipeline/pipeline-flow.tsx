"use client";

import { Plus } from "lucide-react";
import { cn } from "cn";
import { Connector } from "./pipeline-canvas";
import { StepCard } from "./step-card";
import type { Step } from "./types";

export type Layout = "vertical" | "horizontal";

/** The flow of nodes: Start, each step, then the + that opens the agent picker. Lays out down or across. */
export function PipelineFlow({
  steps,
  layout,
  running,
  onChange,
  onRemoveLast,
  onAdd,
  onTrace,
}: {
  steps: Step[];
  layout: Layout;
  running: boolean;
  onChange: (next: Step) => void;
  onRemoveLast: () => void;
  onAdd: () => void;
  onTrace: (stepId: string) => void;
}) {
  const h = layout === "horizontal";
  const nodeWidth = h ? "w-[320px]" : "w-[360px]";
  return (
    <div className={cn("flex", h ? "flex-row items-start" : "flex-col items-center")}>
      <div className="flex flex-col items-center">
        <span className="mb-[-1px] rounded-t-md bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white dark:bg-white dark:text-neutral-950">
          Start
        </span>
        <div
          data-canvas-node
          className={cn(
            "rounded-xl border border-neutral-900/80 bg-white p-4 shadow-sm dark:border-white/70 dark:bg-neutral-900",
            h ? "w-[240px]" : nodeWidth,
          )}
        >
          <div className="flex items-center gap-3">
            <IsoInputIcon className="size-10 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Pipeline input</p>
              <p className="truncate text-xs text-muted-foreground">From the first agent&apos;s input</p>
            </div>
          </div>
        </div>
      </div>

      {steps.map((s, i) => (
        <div key={s.id} className={cn("flex", h ? "flex-row items-start" : "flex-col items-center")}>
          <Connector horizontal={h} />
          <div className={nodeWidth}>
            <StepCard
              steps={steps}
              index={i}
              locked={running}
              onChange={onChange}
              onRemove={i === steps.length - 1 ? onRemoveLast : undefined}
              onTrace={() => onTrace(s.id)}
            />
          </div>
        </div>
      ))}

      {steps.length === 0 && (
        <div className={cn("flex", h ? "flex-row items-start" : "flex-col items-center")}>
          <Connector horizontal={h} />
          <div
            data-canvas-node
            className={cn(
              "rounded-xl border border-dashed border-neutral-300 bg-white/60 px-4 py-6 text-center dark:border-neutral-700 dark:bg-neutral-900/40",
              h ? "w-[260px]" : nodeWidth,
            )}
          >
            <p className="text-sm font-medium text-foreground">No agents yet</p>
            <p className="mt-1 text-xs text-muted-foreground">Each agent&apos;s output becomes the next agent&apos;s input.</p>
          </div>
        </div>
      )}

      <div className={cn("flex", h ? "flex-row items-start" : "flex-col items-center")}>
        <Connector short horizontal={h} />
        <button
          type="button"
          data-canvas-node
          disabled={running}
          onClick={onAdd}
          aria-label="Add agent"
          className={cn(
            "grid size-7 place-items-center rounded-md bg-neutral-900 text-white shadow-sm transition-opacity hover:opacity-80 disabled:opacity-40 dark:bg-white dark:text-neutral-950",
            h && "mt-[22px]",
          )}
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function IsoInputIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="iso-top" x1="8" y1="6" x2="40" y2="24" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FDE68A" />
          <stop offset="1" stopColor="#FB923C" />
        </linearGradient>
        <linearGradient id="iso-left" x1="6" y1="16" x2="24" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="#818CF8" />
          <stop offset="1" stopColor="#4F46E5" />
        </linearGradient>
        <linearGradient id="iso-right" x1="24" y1="26" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F472B6" />
          <stop offset="1" stopColor="#BE185D" />
        </linearGradient>
      </defs>
      <ellipse cx="24" cy="44" rx="14" ry="2.5" fill="#000" opacity="0.08" />
      <path d="M6 16 24 26v17L6 33z" fill="url(#iso-left)" />
      <path d="M42 16 24 26v17l18-10z" fill="url(#iso-right)" />
      <path d="M24 6 42 16 24 26 6 16z" fill="url(#iso-top)" />
      <path d="M24 6 42 16 24 26 6 16z" stroke="#fff" strokeOpacity="0.55" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M24 26v17M6 16l18 10 18-10" stroke="#fff" strokeOpacity="0.35" strokeWidth="0.8" />
      <path d="M26 9.5 19 17h4.5L22 22.5 29.5 14.5H25z" fill="#fff" stroke="#7C2D12" strokeOpacity="0.35" strokeWidth="0.6" strokeLinejoin="round" />
    </svg>
  );
}
