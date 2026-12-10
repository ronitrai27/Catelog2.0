"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import { ArrowLeft, CircleCheck, CircleX, Clock, History, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { api } from "../../../../../convex/_generated/api";
import { AgentLogo } from "../agent-logo";
import { RunConsole, RunOutput } from "../agent-page/run-console";
import { CreditBadge, fmtDuration } from "./credit-badge";

const STALE_MS = 30 * 60_000;
const when = (t: number) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Right panel: past pipeline runs, and the live trace of the one that is running or selected. */
export function HistoryPanel({
  selectedId,
  onSelect,
  onClose,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onClose: () => void;
}) {
  return (
    <aside className="hidden w-[440px] shrink-0 flex-col border-l border-border bg-background md:flex">
      {selectedId ? <Detail id={selectedId} onBack={() => onSelect(null)} onClose={onClose} /> : <List onSelect={onSelect} onClose={onClose} />}
    </aside>
  );
}

function PanelHeader({ title, onBack, onClose, right }: { title: string; onBack?: () => void; onClose: () => void; right?: React.ReactNode }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
      {onBack && (
        <Button variant="ghost" size="icon-sm" aria-label="Back to history" onClick={onBack}>
          <ArrowLeft className="size-4" />
        </Button>
      )}
      <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
      {right}
      <Button variant="ghost" size="icon-sm" aria-label="Close history" onClick={onClose}>
        <X className="size-4" />
      </Button>
    </div>
  );
}

function StatusDot({ status, stale }: { status: string; stale?: boolean }) {
  if (status === "running" && !stale) return <Spinner className="size-3.5" />;
  if (status === "succeeded") return <CircleCheck className="size-4 text-emerald-600" />;
  if (status === "running") return <Clock className="size-4 text-amber-500" />;
  if (status === "queued") return <Spinner className="size-3.5" />;
  if (status === "skipped" || status === "pending" || status === "cancelled") return <span className="size-2 rounded-full bg-neutral-300 dark:bg-neutral-600" />;
  return <CircleX className="size-4 text-red-500" />;
}

function List({ onSelect, onClose }: { onSelect: (id: string) => void; onClose: () => void }) {
  const { results, status, loadMore } = usePaginatedQuery(api.pipelineRuns.list, {}, { initialNumItems: 15 });
  return (
    <>
      <PanelHeader title="History" onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {status === "LoadingFirstPage" ? (
          <div className="grid place-items-center py-16">
            <Spinner />
          </div>
        ) : results.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-8 py-20 text-center">
            <div className="grid size-11 place-items-center rounded-xl border border-dashed border-neutral-300 text-neutral-500 dark:border-neutral-700">
              <History className="size-5" />
            </div>
            <p className="text-sm font-medium">No pipeline runs yet</p>
            <p className="text-xs text-muted-foreground">Every run is saved here with its trace, credits and duration.</p>
          </div>
        ) : (
          results.map((r) => {
            const stale = r.status === "running" && !r.active && Date.now() - r.createdAt > STALE_MS;
            return (
              <button key={r.id} type="button" onClick={() => onSelect(r.id)} className="flex w-full flex-col gap-1.5 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted">
                <span className="flex items-center gap-2">
                  <StatusDot status={r.status} stale={stale} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.name}</span>
                  <CreditBadge value={r.charged} />
                </span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="flex -space-x-1.5">
                    {r.agents.map((a, i) => (
                      <AgentLogo key={i} name={a.name} logoUrl={a.logoUrl} animated={false} className="size-5 text-[10px]" />
                    ))}
                  </span>
                  <span>
                    {r.done}/{r.stepCount} steps
                  </span>
                  <span>·</span>
                  <span>{stale ? "Interrupted" : r.durationMs != null ? fmtDuration(r.durationMs) : r.status === "running" ? "Running" : "-"}</span>
                  <span className="ml-auto">{when(r.createdAt)}</span>
                </span>
              </button>
            );
          })
        )}
        {status === "CanLoadMore" && (
          <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => loadMore(15)}>
            Load more
          </Button>
        )}
      </div>
    </>
  );
}

function Detail({ id, onBack, onClose }: { id: string; onBack: () => void; onClose: () => void }) {
  const d = useQuery(api.pipelineRuns.detail, { id: id as never });
  const [open, setOpen] = useState<string | null>(null);
  if (d === undefined)
    return (
      <>
        <PanelHeader title="Pipeline run" onBack={onBack} onClose={onClose} />
        <div className="grid flex-1 place-items-center">
          <Spinner />
        </div>
      </>
    );
  const running = d.status === "running" || d.status === "queued";
  const label = { queued: "Starting", running: "Running", succeeded: "Succeeded", failed: "Failed", cancelled: "Stopped" }[d.status] ?? d.status;
  const focus = open ?? d.steps.find((s) => s.status === "running")?.stepId ?? null;
  return (
    <>
      <PanelHeader title={d.name} onBack={onBack} onClose={onClose} />
      <div className="grid shrink-0 grid-cols-3 gap-px border-b border-border bg-border text-center">
        <Stat label="Status" value={label} tone={running ? "blue" : d.status === "succeeded" ? "green" : d.status === "cancelled" ? undefined : "red"} />
        <div className="bg-background py-2.5">
          <p className="text-[11px] text-muted-foreground">Credits used</p>
          <div className="mt-1 flex justify-center">
            <CreditBadge value={d.charged} />
          </div>
        </div>
        <Stat label="Duration" value={d.durationMs != null ? fmtDuration(d.durationMs) : running ? "Running" : "-"} />
      </div>

      {(d.error || d.heldCredits > 0) && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground">
          {d.error && <span className="min-w-0 flex-1 text-red-600">{d.error}</span>}
          {d.heldCredits > 0 && (
            <span className="ml-auto flex items-center gap-1.5">
              Held for next steps <CreditBadge value={d.heldCredits} />
            </span>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {d.steps.map((s, i) => {
          const isOpen = focus === s.stepId;
          return (
            <div key={s.stepId} className="mb-2 overflow-hidden rounded-xl border border-border">
              <button type="button" onClick={() => setOpen(isOpen ? "" : s.stepId)} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-muted/50">
                <StatusDot status={s.status} />
                <AgentLogo name={s.agentName} logoUrl={s.logoUrl} animated={false} className="size-6 text-xs" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  <span className="mr-1 font-mono text-[11px] font-normal text-muted-foreground">{i + 1}</span>
                  {s.agentName}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">{fmtDuration(s.durationMs)}</span>
                {s.chargedCredits != null && <CreditBadge value={s.chargedCredits} />}
              </button>
              {isOpen && <StepDetail step={s} />}
            </div>
          );
        })}
      </div>
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "green" | "red" | "blue" }) {
  return (
    <div className="bg-background py-2.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-sm font-medium", tone === "green" && "text-emerald-600", tone === "red" && "text-red-600", tone === "blue" && "text-blue-600")}>{value}</p>
    </div>
  );
}

type StepRow = {
  stepId: string;
  agentName: string;
  agentSlug: string;
  logoUrl: string | null;
  status: string;
  error: string | null;
  runId: string | null;
  chargedCredits: number | null;
  holdCredits: number | null;
  durationMs: number | null;
  startedAt: number | null;
  outputJson: string | null;
  events: Array<{ seq: number; type: string; dataJson: string; at: number }>;
};

function StepDetail({ step }: { step: StepRow }) {
  const [tab, setTab] = useState<"trace" | "output">("trace");
  const live = step.status === "running";
  return (
    <div className="border-t border-border">
      <div className="flex gap-1 px-3 pt-2.5">
        {(["trace", "output"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={cn("rounded-md px-2.5 py-1 text-xs font-medium capitalize", tab === t ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="flex h-72 flex-col p-3">
        {step.status === "pending" || step.status === "skipped" ? (
          <p className="m-auto text-xs text-muted-foreground">{step.status === "skipped" ? "Skipped: an earlier step failed." : "Waiting for earlier steps."}</p>
        ) : tab === "trace" ? (
          <RunConsole
            events={step.events}
            base={step.startedAt ?? 0}
            live={live}
            runLabel={`run-${(step.runId ?? "").slice(0, 8)} · ${step.agentSlug}`}
            error={step.error}
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <RunOutput outputJson={step.outputJson} status={step.status === "succeeded" ? "succeeded" : step.status} filename={step.agentSlug} title={step.agentName} />
          </div>
        )}
      </div>
    </div>
  );
}
