"use client";

import { cn } from "cn";
import { useMutation, useQuery } from "convex/react";
import { Bot, ChefHat, Columns3, FilePlus2, FolderOpen, History, Play, Rows3, Save, ScanSearch, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "../../../../../convex/_generated/api";
import { flattenSchema, type Compat, type FlatField, type Mapping } from "../../../../../convex/lib/pipelineIO";
import { AgentPicker, creditsFor } from "./agent-picker";
import { CreditBadge } from "./credit-badge";
import { HistoryPanel } from "./history-panel";
import { PipelineCanvas, type CanvasHandle } from "./pipeline-canvas";
import { PipelineFlow, type Layout } from "./pipeline-flow";
import { upstreamFields, type AgentCard, type Step } from "./types";
import { toSaved, usePipelineRun } from "./use-run-pipeline";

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
  const onAttach = useCallback((id: string) => {
    setSelectedRun(id);
    setPanelOpen(true);
  }, []);

  // ─── Saved pipeline: ?p=<id> in the URL, so a refresh reloads it and re-attaches to its run ───
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const [toLoad, setToLoad] = useState<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("p");
    if (id) setToLoad(id);
  }, []);
  const loaded = useQuery(api.pipelines.get, toLoad ? { id: toLoad as never } : "skip");
  useEffect(() => {
    if (!toLoad || loaded === undefined) return;
    setToLoad(null);
    if (!loaded) return void toast.error("That pipeline was not found.");
    const next: Step[] = [];
    for (const s of loaded.steps) {
      if (!s.agent) {
        toast.error("A step's agent was removed from the marketplace, so that step was dropped.");
        continue;
      }
      next.push({
        id: s.stepId,
        agent: s.agent,
        inputs: flattenSchema(s.agent.inputSchemaJson, "in"),
        outputs: flattenSchema(s.agent.outputSchemaJson, "out"),
        mappings: JSON.parse(s.mappingsJson) as Mapping[],
        manual: JSON.parse(s.manualJson) as Record<string, string>,
        status: "idle",
      });
    }
    setSteps(next);
    setName(loaded.name);
    setPipelineId(loaded.id);
    setCounter(Math.max(0, ...next.map((s) => Number(s.id.replace(/\D/g, "")) || 0)) + 1);
    refit();
  }, [toLoad, loaded]);

  const saveMutation = useMutation(api.pipelines.save);
  const save = useCallback(async (): Promise<string | null> => {
    if (steps.length === 0) return null;
    const id = await saveMutation({ id: (pipelineId ?? undefined) as never, name, steps: steps.map(toSaved) });
    if (id !== pipelineId) {
      setPipelineId(id);
      window.history.replaceState(null, "", `?p=${id}`);
    }
    return id;
  }, [steps, pipelineId, name, saveMutation]);

  const saveNow = async () => {
    try {
      await save();
      toast.success("Pipeline saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the pipeline.");
    }
  };

  const openPipeline = (id: string | null) => {
    detach();
    setSelectedRun(null);
    if (!id) {
      setSteps([]);
      setName("Untitled pipeline");
      setPipelineId(null);
      setCounter(1);
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }
    window.history.replaceState(null, "", `?p=${id}`);
    setToLoad(id);
  };

  const { run, cancel, detach, running, starting } = usePipelineRun({ steps, setSteps, name, pipelineId, save, onAttach });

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
            {running && !starting ? (
              <Button size="sm" variant="outline" onClick={cancel}>
                <Square className="size-3.5" /> Stop
              </Button>
            ) : (
              <Button size="sm" disabled={steps.length === 0 || starting} onClick={run}>
                {starting ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />} Run
              </Button>
            )}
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
            <StepDock onAgent={() => setPickerOpen(true)} onSave={saveNow} onOpen={openPipeline} canSave={steps.length > 0} disabled={running} />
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

const DOCK_BUTTON = "flex w-24 flex-col items-center gap-1 rounded-xl px-3 py-2 text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:text-neutral-400 disabled:hover:bg-transparent";

/** Bottom-center dock: add an agent, save this pipeline, open a saved one. */
function StepDock({
  onAgent,
  onSave,
  onOpen,
  canSave,
  disabled,
}: {
  onAgent: () => void;
  onSave: () => void;
  onOpen: (id: string | null) => void;
  canSave: boolean;
  disabled: boolean;
}) {
  const saved = useQuery(api.pipelines.list);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center">
      <div className="pointer-events-auto flex divide-x divide-border rounded-2xl border border-border bg-white/95 p-1.5 shadow-md backdrop-blur dark:bg-neutral-900/95">
        <DockButton label="Agent" hint="Add an agent step" icon={Bot} disabled={disabled} onClick={onAgent} />
        <DockButton label="Save" hint="Save this pipeline" icon={Save} disabled={disabled || !canSave} onClick={onSave} />
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={disabled}
            render={
              <button type="button" aria-label="Pipelines" className={DOCK_BUTTON}>
                <FolderOpen className="size-[18px]" />
                <span className="text-xs font-medium">Pipelines</span>
              </button>
            }
          />
          <DropdownMenuContent side="top" align="center" className="w-64 p-1.5">
            <DropdownMenuItem onClick={() => onOpen(null)} className="flex cursor-pointer items-center gap-2 text-xs">
              <FilePlus2 className="size-3.5" /> New pipeline
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[11px] text-muted-foreground">Saved</DropdownMenuLabel>
            {saved === undefined ? (
              <div className="flex justify-center py-3">
                <Spinner className="size-4" />
              </div>
            ) : saved.length === 0 ? (
              <p className="px-2 py-2 text-xs text-muted-foreground">No saved pipelines yet.</p>
            ) : (
              saved.map((p) => (
                <DropdownMenuItem key={p.id} onClick={() => onOpen(p.id)} className="flex cursor-pointer items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className="text-muted-foreground">
                    {p.stepCount} {p.stepCount === 1 ? "step" : "steps"}
                  </span>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function DockButton({ label, hint, icon: Icon, disabled, onClick }: { label: string; hint: string; icon: typeof Bot; disabled: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<button type="button" aria-label={label} disabled={disabled} onClick={onClick} className={DOCK_BUTTON} />}>
        <Icon className="size-[18px]" />
        <span className="text-xs font-medium">{label}</span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
