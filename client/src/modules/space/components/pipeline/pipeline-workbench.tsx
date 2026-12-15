"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { CloudAlert, CloudCheck, CloudUpload, ExternalLink, Play, Square, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api } from "../../../../../convex/_generated/api";
import { flattenSchema, type Compat, type FlatField, type Mapping } from "../../../../../convex/lib/pipelineIO";
import { openRun } from "../runs/run-store";
import { AgentPicker } from "./agent-picker";
import { CreditIcon, Credits, HOLD_HINT, fmtNum } from "./credit-badge";
import { IsoInputIcon } from "./pipeline-flow";
import { PipelineCanvas, type CanvasHandle } from "./pipeline-canvas";
import { PipelineFlow } from "./pipeline-flow";
import { upstreamFields, type AgentCard, type Step, type StepStatus } from "./types";
import { toSaved } from "./use-run-pipeline";

const ACTIVE = new Set(["queued", "running"]);
const SAVE_DELAY = 600;
const errText = (err: unknown, fallback: string) =>
  err instanceof ConvexError ? ((err.data as { message?: string })?.message ?? fallback) : err instanceof Error ? err.message : fallback;

type Saved = NonNullable<ReturnType<typeof useQuery<typeof api.pipelines.get>>>;

/** A saved pipeline (as `pipelines.get` returns it) as canvas steps. Steps whose agent is gone are dropped. */
export function stepsFromSaved(saved: Saved): Step[] {
  return saved.steps.flatMap((s) =>
    s.agent
      ? [
          {
            id: s.stepId,
            agent: s.agent as AgentCard,
            inputs: flattenSchema(s.agent.inputSchemaJson, "in"),
            outputs: flattenSchema(s.agent.outputSchemaJson, "out"),
            mappings: JSON.parse(s.mappingsJson) as Mapping[],
            manual: JSON.parse(s.manualJson) as Record<string, string>,
            status: "idle" as StepStatus,
          },
        ]
      : [],
  );
}

/**
 * The pipeline panel beside the chat. Convex is the source of truth: Chef edits the same document (pipeline_edit,
 * pipeline_set_inputs) and the panel follows it live. What the user types is kept locally only until it is saved
 * (debounced), then the document comes back through the subscription, so the two never drift apart.
 * Run starts the SAVED pipeline on the server (temporal.startSaved: typed there, refused if a field is missing);
 * Stop cancels it. Per-step status, credits and trace come from the newest run.
 */
export function PipelineWorkbench({ pipelineId, chatId, onClose }: { pipelineId: string; chatId?: string | null; onClose?: () => void }) {
  const saved = useQuery(api.pipelines.get, { id: pipelineId as never });
  const summary = useQuery(api.pipelines.summary, { pipelineId: pipelineId as never });
  const latest = useQuery(api.pipelineRuns.latestFor, { pipelineId: pipelineId as never });
  const detail = useQuery(api.pipelineRuns.detail, latest ? { id: latest.id as never } : "skip");
  const save = useMutation(api.pipelines.save);
  const startSaved = useAction(api.temporal.startSaved);
  const cancelRun = useMutation(api.pipelineRuns.cancel);

  // the user's unsaved edits; null = show the document as stored
  const [draft, setDraft] = useState<{ name: string; steps: Step[] } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  /** Save status for the header: an edit waits SAVE_DELAY, then is written; Chef's own edits are already saved. */
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const canvas = useRef<CanvasHandle | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ name: string; steps: Step[] } | null>(null);

  const base = useMemo(() => (saved ? { name: saved.name, steps: stepsFromSaved(saved) } : null), [saved]);
  const current = draft ?? base;

  // the newest run's state on each card (only when that run is of the pipeline as it is now)
  const steps = useMemo(() => {
    const list = current?.steps ?? [];
    if (!detail) return list;
    const byId = new Map(detail.steps.map((s) => [s.stepId, s]));
    if (!list.every((s) => byId.has(s.id))) return list;
    return list.map((s) => {
      const d = byId.get(s.id)!;
      return { ...s, status: (d.status === "pending" ? "idle" : d.status) as StepStatus, runId: d.runId ?? undefined, charged: d.chargedCredits ?? undefined, error: d.error ?? undefined };
    });
  }, [current, detail]);

  const running = starting || (!!latest && ACTIVE.has(latest.status));

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setSaveState("saving");
    try {
      await save({ id: pipelineId as never, name: next.name, steps: next.steps.map(toSaved) });
      if (!pending.current) setSaveState("saved");
    } catch (err) {
      setSaveState("error");
      toast.error(errText(err, "Could not save the pipeline."));
    } finally {
      // the subscription brings the saved document back; drop the draft unless the user kept typing
      if (!pending.current) setDraft(null);
    }
  }, [pipelineId, save]);

  const edit = useCallback(
    (next: { name: string; steps: Step[] }) => {
      setDraft(next);
      pending.current = next;
      setSaveState("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY);
    },
    [flush],
  );
  // a pending edit is saved when the panel closes
  useEffect(() => () => void flush(), [flush]);

  const refit = () => requestAnimationFrame(() => requestAnimationFrame(() => canvas.current?.fit()));
  const count = current?.steps.length ?? 0;
  useEffect(() => {
    refit();
  }, [count]);

  const add = (card: AgentCard, inputs: FlatField[], outputs: FlatField[], result: Compat | null) => {
    if (!current) return;
    const used = new Set(current.steps.map((s) => s.id));
    let n = 1;
    while (used.has(`s${n}`)) n++;
    edit({ ...current, steps: [...current.steps, { id: `s${n}`, agent: card, inputs, outputs, mappings: result?.mappings ?? [], manual: {}, status: "idle" }] });
    setPickerOpen(false);
  };

  const run = async () => {
    if (starting) return;
    setStarting(true);
    try {
      await flush();
      const { id } = await startSaved({ pipelineId: pipelineId as never, chatId: chatId ?? undefined, idempotencyKey: crypto.randomUUID() });
      toast.success("Pipeline started. It keeps running if you close this tab.");
      void id;
    } catch (err) {
      toast.error(errText(err, "Could not start the pipeline."));
    } finally {
      setStarting(false);
    }
  };
  const stop = async () => {
    if (!latest) return;
    try {
      await cancelRun({ id: latest.id as never });
      toast("Stopping the pipeline…");
    } catch (err) {
      toast.error(errText(err, "Could not stop the pipeline."));
    }
  };

  const view = summary?.ok ? summary.pipeline : null;
  const missing = view ? view.steps.reduce((n, s) => n + s.missing.length, 0) : 0;
  const upstream = useMemo(() => upstreamFields(steps, steps.length), [steps]);

  if (saved === null) {
    return (
      <PanelShell onClose={onClose} title="Pipeline">
        <p className="p-6 text-sm text-muted-foreground">This pipeline was deleted or isn&apos;t yours.</p>
      </PanelShell>
    );
  }

  return (
    <TooltipProvider>
      <PanelShell
        onClose={onClose}
        title={current?.name ?? "Pipeline"}
        onRename={current ? (name) => edit({ ...current, name }) : undefined}
        sub={
          !view ? (
            "Loading…"
          ) : (
            <>
              {view.steps.length} step{view.steps.length === 1 ? "" : "s"}
              {view.maxCredits !== null && (
                <>
                  <span>·</span>
                  <Credits value={view.maxCredits} title={HOLD_HINT} className="text-foreground" />
                </>
              )}
              {!view.ready && view.steps.length > 0 && <span className="text-amber-700 dark:text-amber-300">· {missing ? `${missing} field${missing === 1 ? "" : "s"} missing` : (view.warnings[0] ?? "not ready")}</span>}
              {detail && (
                <span className="text-muted-foreground">
                  · last run {detail.status}
                  {detail.charged ? ` · ${fmtNum(detail.charged)} credits` : ""}
                </span>
              )}
            </>
          )
        }
        actions={
          <>
            {saved && <SaveStatus state={saveState} />}
            <a
              href={`/space/pipeline?p=${pipelineId}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ExternalLink className="size-3.5" /> Builder
            </a>
            {running && !starting ? (
              <Button size="sm" variant="outline" onClick={stop}>
                <Square className="size-3.5" /> Stop
              </Button>
            ) : (
              <Button size="sm" disabled={!view?.ready || starting} onClick={run} className="bg-violet-600 text-white hover:bg-violet-700">
                {starting ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />} Run
                {view?.ready && view.maxCredits !== null && (
                  <span title={HOLD_HINT} className="inline-flex items-center gap-1 tabular-nums">
                    · <CreditIcon /> {fmtNum(view.maxCredits)} credits
                  </span>
                )}
              </Button>
            )}
          </>
        }
      >
        <div className="relative min-h-0 flex-1">
          {current === null ? (
            <div className="flex h-full items-center justify-center">
              <Spinner className="size-5" />
            </div>
          ) : (
            <PipelineCanvas handleRef={canvas}>
              <PipelineFlow
                steps={steps}
                layout="vertical"
                running={running}
                onChange={(next) => edit({ ...current, steps: current.steps.map((s) => (s.id === next.id ? { ...next, status: "idle" } : s)) })}
                onRemoveLast={() => edit({ ...current, steps: current.steps.slice(0, -1) })}
                onAdd={() => setPickerOpen(true)}
                onTrace={(stepId) => {
                  const runId = steps.find((s) => s.id === stepId)?.runId;
                  if (runId) openRun(runId);
                }}
              />
            </PipelineCanvas>
          )}
          <AgentPicker open={pickerOpen} onOpenChange={setPickerOpen} upstream={upstream} excludeIds={steps.map((s) => s.agent.id)} onPick={add} />
        </div>
      </PanelShell>
    </TooltipProvider>
  );
}

function PanelShell({
  title,
  sub,
  actions,
  onClose,
  onRename,
  children,
}: {
  title: string;
  sub?: React.ReactNode;
  actions?: React.ReactNode;
  onClose?: () => void;
  onRename?: (name: string) => void;
  children: React.ReactNode;
}) {
  const [name, setName] = useState(title);
  useEffect(() => setName(title), [title]);
  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background">
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <IsoInputIcon className="size-8 shrink-0" />
          <div className="min-w-0">
            {onRename ? (
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => {
                  const n = name.trim() || "Untitled pipeline";
                  if (n !== title) onRename(n);
                  else setName(title);
                }}
                aria-label="Pipeline name"
                className="w-full max-w-xs truncate rounded-md bg-transparent px-1 -mx-1 text-sm font-semibold tracking-tight outline-none hover:bg-muted focus:bg-muted"
              />
            ) : (
              <p className="truncate text-sm font-semibold">{title}</p>
            )}
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">{sub}</div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {actions}
          {onClose && (
            <Button size="icon" variant="ghost" className="size-8" onClick={onClose} aria-label="Close the pipeline panel">
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

/** Cloud icon in the header: the user sees that every agent added, removed or edited is kept. */
function SaveStatus({ state }: { state: "saved" | "saving" | "error" }) {
  const label = state === "saving" ? "Saving…" : state === "error" ? "Not saved" : "Saved";
  const Icon = state === "saving" ? CloudUpload : state === "error" ? CloudAlert : CloudCheck;
  return (
    <span
      role="status"
      aria-live="polite"
      title={state === "saved" ? "All changes are saved" : state === "saving" ? "Saving your changes" : "Could not save. Your next edit tries again."}
      className={
        "inline-flex h-8 items-center gap-1.5 px-1.5 text-xs font-medium transition-colors " +
        (state === "error" ? "text-red-600 dark:text-red-400" : "text-muted-foreground")
      }
    >
      <Icon className={"size-4" + (state === "saving" ? " animate-pulse text-violet-600 dark:text-violet-400" : "")} />
      {label}
    </span>
  );
}
