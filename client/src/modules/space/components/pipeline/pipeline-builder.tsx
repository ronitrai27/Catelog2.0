"use client";

import { cn } from "cn";
import { Bot, ChefHat, Columns3, History, Play, Rows3, ScanSearch, ShieldCheck, Shuffle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { Compat, FlatField } from "../../../../../convex/lib/pipelineIO";
import { AgentPicker, creditsFor } from "./agent-picker";
import { CreditBadge } from "./credit-badge";
import { HistoryPanel } from "./history-panel";
import { PipelineCanvas, type CanvasHandle } from "./pipeline-canvas";
import { PipelineFlow, type Layout } from "./pipeline-flow";
import { upstreamFields, type AgentCard, type Step } from "./types";
import { useRunPipeline } from "./use-run-pipeline";

/** Read once by the Chef input on the Space home, which then clears it. */
export const CHEF_PREFILL_KEY = "catelog:chef-prefill";

export function PipelineBuilder() {
  const router = useRouter();
  const [name, setName] = useState("Untitled pipeline");
  const [steps, setSteps] = useState<Step[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [counter, setCounter] = useState(1);
  const [layout, setLayout] = useState<Layout>("vertical");
  const [panelOpen, setPanelOpen] = useState(false);
  const [selectedRun, setSelectedRun] = useState<string | null>(null);
  const canvas = useRef<CanvasHandle | null>(null);

  const patch = useCallback((id: string, p: Partial<Step>) => setSteps((all) => all.map((s) => (s.id === id ? { ...s, ...p } : s))), []);
  const onStarted = useCallback((id: string) => {
    setSelectedRun(id);
    setPanelOpen(true);
  }, []);
  const { run, running } = useRunPipeline(steps, patch, name, onStarted);

  const upstream = useMemo(() => upstreamFields(steps, steps.length), [steps]);
  const estimate = steps.reduce((sum, s) => sum + (creditsFor(s.agent.minMicros) ?? 0), 0);

  // Re-fit after React has laid the new nodes out
  const refit = () => requestAnimationFrame(() => requestAnimationFrame(() => canvas.current?.fit()));

  const add = (card: AgentCard, inputs: FlatField[], outputs: FlatField[], result: Compat | null) => {
    setSteps((all) => [...all, { id: `s${counter}`, agent: card, inputs, outputs, mappings: result?.mappings ?? [], manual: {}, status: "idle" }]);
    setCounter((n) => n + 1);
    setPickerOpen(false);
    refit();
  };

  const setLayoutAndFit = (next: Layout) => {
    setLayout(next);
    refit();
  };

  const buildWithChef = () => {
    try {
      sessionStorage.setItem(CHEF_PREFILL_KEY, "Build me an agent pipeline that ");
    } catch {
      /* private mode: the chef just opens empty */
    }
    router.push("/space");
  };

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-1 flex-col bg-background">
        {/* Header */}
        <div className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border px-5">
          <div className="min-w-0">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => !name.trim() && setName("Untitled pipeline")}
              aria-label="Pipeline name"
              className="w-full max-w-sm truncate rounded-md bg-transparent px-1 -mx-1 text-base font-semibold tracking-tight text-foreground outline-none hover:bg-neutral-100 focus:bg-neutral-100 dark:hover:bg-neutral-900 dark:focus:bg-neutral-900"
            />
            <p className="text-xs text-muted-foreground">Agent pipeline · each output feeds the next input</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-2 rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground sm:inline-flex">
              {steps.length} {steps.length === 1 ? "step" : "steps"}
              {estimate > 0 && <CreditBadge value={Math.round(estimate * 100) / 100} prefix="from" />}
            </span>
            <Button variant="outline" size="sm" onClick={() => setPanelOpen((o) => !o)} aria-pressed={panelOpen}>
              <History className="size-3.5" /> History
            </Button>
            <Button size="sm" onClick={buildWithChef}>
              <ChefHat className="size-3.5" /> Build with Chef
            </Button>
            <Button size="sm" disabled={steps.length === 0 || running} onClick={run}>
              {running ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />} Run
            </Button>
          </div>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1">
          <div className="relative min-w-0 flex-1">
            <PipelineCanvas handleRef={canvas}>
              <PipelineFlow
                steps={steps}
                layout={layout}
                running={running}
                onChange={(next) => patch(next.id, next)}
                onRemoveLast={() => {
                  setSteps((all) => all.slice(0, -1));
                  refit();
                }}
                onAdd={() => setPickerOpen(true)}
                onTrace={() => setPanelOpen(true)}
              />
            </PipelineCanvas>

            <Formatter layout={layout} onLayout={setLayoutAndFit} onFit={() => canvas.current?.fit()} />
            <StepDock onAgent={() => setPickerOpen(true)} disabled={running} />
            <AgentPicker open={pickerOpen} onOpenChange={setPickerOpen} upstream={upstream} excludeIds={steps.map((s) => s.agent.id)} onPick={add} />
          </div>

          {panelOpen && <HistoryPanel selectedId={selectedRun} onSelect={setSelectedRun} onClose={() => setPanelOpen(false)} />}
        </div>
      </div>
    </TooltipProvider>
  );
}

/** Top-right of the canvas: arrange the nodes down or across, or scale everything to fit the screen. */
function Formatter({ layout, onLayout, onFit }: { layout: Layout; onLayout: (l: Layout) => void; onFit: () => void }) {
  const items = [
    { key: "vertical", label: "Arrange vertically", icon: Rows3, active: layout === "vertical", run: () => onLayout("vertical") },
    { key: "horizontal", label: "Arrange horizontally", icon: Columns3, active: layout === "horizontal", run: () => onLayout("horizontal") },
    { key: "fit", label: "Fit to screen", icon: ScanSearch, active: false, run: onFit },
  ];
  return (
    <div data-canvas-ui className="absolute right-4 top-4 z-10 flex gap-0.5 rounded-xl border border-border bg-white/95 p-1 shadow-sm backdrop-blur dark:bg-neutral-900/95">
      {items.map((it) => (
        <Tooltip key={it.key}>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={it.label}
                onClick={it.run}
                className={cn(
                  "grid size-8 place-items-center rounded-lg text-neutral-600 transition-colors hover:bg-muted dark:text-neutral-300",
                  it.active && "bg-neutral-900 text-white hover:bg-neutral-900 dark:bg-white dark:text-neutral-950 dark:hover:bg-white",
                )}
              />
            }
          >
            <it.icon className="size-4" />
          </TooltipTrigger>
          <TooltipContent>{it.label}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

const DOCK_ITEMS = [
  { label: "Agent", icon: Bot, hint: "Add a cloud agent" },
  { label: "Mapper", icon: Shuffle, hint: "Reshape output to fit the next input" },
  { label: "Approval", icon: ShieldCheck, hint: "Pause for your review" },
];

/** Bottom-center step picker. Agent works; Mapper and Approval are still to come. */
function StepDock({ onAgent, disabled }: { onAgent: () => void; disabled: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center">
      <div className="pointer-events-auto flex rounded-2xl border border-border bg-white/95 p-1.5 shadow-md backdrop-blur dark:bg-neutral-900/95">
        {DOCK_ITEMS.map((item, i) => {
          const live = item.label === "Agent";
          return (
            <Tooltip key={item.label}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    disabled={!live || disabled}
                    onClick={live ? onAgent : undefined}
                    aria-label={item.label}
                    className={cn(
                      "flex w-24 flex-col items-center gap-1 rounded-xl px-3 py-2",
                      live && !disabled ? "cursor-pointer text-foreground hover:bg-muted" : "cursor-not-allowed text-neutral-500 dark:text-neutral-400",
                      i > 0 && "border-l border-border rounded-l-none",
                    )}
                  />
                }
              >
                <item.icon className="size-[18px]" />
                <span className="text-xs font-medium">{item.label}</span>
              </TooltipTrigger>
              <TooltipContent>{live ? item.hint : `${item.hint} · coming soon`}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
