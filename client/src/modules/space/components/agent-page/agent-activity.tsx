"use client";

import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { AgentActivityCharts, type DailyPoint } from "./agent-activity-charts";

type Stats = { totalRuns: number; successRuns: number; failedRuns: number; totalLatencyMs: number };

const DOT_DAYS = 14;
const DOT_ROWS = 6;

type Tone = "violet" | "emerald" | "rose" | "sky";
const TONE: Record<Tone, string> = {
  violet: "bg-violet-400",
  emerald: "bg-violet-500",
  rose: "bg-purple-400",
  sky: "bg-indigo-400",
};

/** Last 14 days, one column of dots per day (quiet days keep a single faint base dot), height scaled to the busiest day. */
function DotBars({ values, tone, label }: { values: number[]; tone: Tone; label: string }) {
  const max = Math.max(...values, 0);
  return (
    <div role="img" aria-label={label} className="grid shrink-0 grid-flow-col gap-[2px]" style={{ gridTemplateRows: `repeat(${DOT_ROWS}, 4px)` }}>
      {values.flatMap((v, c) => {
        const h = max > 0 && v > 0 ? Math.max(1, Math.round((v / max) * DOT_ROWS)) : 0;
        return Array.from({ length: DOT_ROWS }, (_, r) => {
          const filled = DOT_ROWS - r <= h;
          return (
            <span
              key={`${c}-${r}`}
              className={`size-[4px] rounded-full ${filled ? TONE[tone] : r === DOT_ROWS - 1 ? "bg-foreground/10" : "bg-transparent"}`}
            />
          );
        });
      })}
    </div>
  );
}

function Stat({
  label,
  value,
  note,
  dots,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  dots?: number[];
  tone: Tone;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-xl bg-muted/60 ring-1 ring-border/60">
      <div className="flex flex-1 items-end justify-between gap-3 rounded-xl bg-background p-4 shadow-2xs ring-1 ring-border/60">
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">{label}</p>
          <p className="mt-1 whitespace-nowrap text-2xl font-semibold tracking-tight tabular-nums text-foreground">{value}</p>
        </div>
        {dots && <DotBars values={dots} tone={tone} label={`${label}, last ${DOT_DAYS} days`} />}
      </div>
      <p className="truncate px-4 py-2 text-[11px] text-muted-foreground">{note ?? "\u00a0"}</p>
    </div>
  );
}

/**
 * Stats and charts. The page itself is cached for up to 20 minutes, so this reads Convex live
 * and only falls back to the cached numbers until the first answer arrives.
 */
export function AgentActivity({ slug, initial }: { slug: string; initial: { stats: Stats; daily: DailyPoint[] } }) {
  const live = useQuery(api.agentPage.activity, { slug });
  const { stats, daily } = live ?? initial;
  const latency = live?.latency;
  const hasRuns = stats.totalRuns > 0;
  const avgLatency = hasRuns ? Math.round(stats.totalLatencyMs / stats.totalRuns) : null;
  const series = useMemo(() => {
    const byDay = new Map(daily.map((d) => [d.day, d]));
    const out = { runs: [] as number[], ok: [] as number[], failed: [] as number[], latency: [] as number[] };
    for (let i = DOT_DAYS - 1; i >= 0; i--) {
      const d = byDay.get(new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10));
      out.runs.push(d?.totalRuns ?? 0);
      out.ok.push(d?.successRuns ?? 0);
      out.failed.push(d?.failedRuns ?? 0);
      out.latency.push(d && d.totalRuns > 0 ? d.totalLatencyMs / d.totalRuns : 0);
    }
    return out;
  }, [daily]);
  const successRate = hasRuns ? Math.round((stats.successRuns / stats.totalRuns) * 100) : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Total runs" value={hasRuns ? stats.totalRuns.toLocaleString() : "0"} note="Runs per day" dots={series.runs} tone="violet" />
        <Stat
          label="Success"
          value={hasRuns ? stats.successRuns.toLocaleString() : "—"}
          note={successRate !== null ? `${successRate}% success rate` : undefined}
          dots={series.ok}
          tone="emerald"
        />
        <Stat label="Failed" value={hasRuns ? stats.failedRuns.toLocaleString() : "—"} note="Failures per day" dots={series.failed} tone="rose" />
        <Stat
          label="Avg latency"
          value={avgLatency !== null ? `${(avgLatency / 1000).toFixed(avgLatency < 10_000 ? 1 : 0)} s` : "None"}
          note="Average per day"
          dots={series.latency}
          tone="sky"
        />
      </div>

      {hasRuns ? (
        <AgentActivityCharts daily={daily} runs={latency} />
      ) : (
        <div className="rounded-xl border border-dashed border-border px-6 py-10 text-center">
          <p className="text-sm font-medium text-foreground">No runs before</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Nobody has called this agent yet, so you would be the first. Charts appear after the first run.
          </p>
        </div>
      )}
    </div>
  );
}
