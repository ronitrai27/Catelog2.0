"use client";

import React, { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";

export interface DailyPoint {
  day: string;
  totalRuns: number;
  successRuns: number;
  failedRuns: number;
  totalLatencyMs: number;
}

/** One finished run: when it ended, how long it took. */
export interface RunPoint {
  at: number;
  ms: number;
  ok: boolean;
}

const RANGES = [7, 30, 45] as const;
type Range = (typeof RANGES)[number];

const GREEN = "oklch(0.84 0.24 128)";
const RED = "oklch(0.68 0.21 25)";
const PURPLE = "#7c3aed";
const LILAC = "#c084fc";
const YELLOW = "#facc15";

const runsConfig = {
  successRuns: { label: "Success", color: GREEN },
  failedRuns: { label: "Failed", color: RED },
} satisfies ChartConfig;

const dayStr = (offsetFromToday: number) => new Date(Date.now() - offsetFromToday * 86_400_000).toISOString().slice(0, 10);

/** `days` days ending today, quiet days filled with zeros so the axis is continuous. `back` shifts the window into the past. */
function window(daily: DailyPoint[], days: number, back = 0) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = dayStr(i + back);
    const d = byDay.get(day);
    out.push({
      x: days - 1 - i,
      day,
      label: day.slice(5),
      totalRuns: d?.totalRuns ?? 0,
      successRuns: d?.successRuns ?? 0,
      failedRuns: d?.failedRuns ?? 0,
      latencyMs: d?.totalLatencyMs ?? 0,
      avgMs: d && d.totalRuns > 0 ? Math.round(d.totalLatencyMs / d.totalRuns) : null,
    });
  }
  return out;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const fmtSec = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`);

function pctChange(now: number, before: number): number | null {
  if (before <= 0) return null;
  return ((now - before) / before) * 100;
}

function Delta({ pct, goodWhenDown = false }: { pct: number | null; goodWhenDown?: boolean }) {
  if (pct === null || !Number.isFinite(pct)) return null;
  const up = pct >= 0;
  const good = goodWhenDown ? !up : up;
  return (
    <span
      className={`rounded-md px-2 py-0.5 text-sm font-medium ${
        good
          ? "bg-lime-200 text-lime-900 dark:bg-lime-950 dark:text-lime-300"
          : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
      }`}
    >
      {up ? "+" : ""}
      {pct.toFixed(1)}%
    </span>
  );
}

function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="inline-flex rounded-lg bg-background p-0.5 shadow-2xs ring-1 ring-border">
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(r)}
          className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            value === r ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {r}d
        </button>
      ))}
    </div>
  );
}

function LegendCard({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div className="min-w-0 flex-1 rounded-xl bg-background px-3.5 py-2.5 shadow-2xs ring-1 ring-border/60">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

function Card({
  title,
  value,
  delta,
  range,
  onRange,
  children,
  legend,
}: {
  title: string;
  value: string;
  delta: React.ReactNode;
  range: Range;
  onRange: (r: Range) => void;
  children: React.ReactNode;
  legend: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-muted/50 p-4 ring-1 ring-border/50">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{title}</p>
          <p className="mt-1 flex items-center gap-2.5 text-3xl font-semibold tracking-tight tabular-nums text-foreground">
            {value}
            {delta}
          </p>
        </div>
        <RangePicker value={range} onChange={onRange} />
      </div>
      <div className="mt-4">{children}</div>
      <div className="mt-3 flex gap-2.5">{legend}</div>
    </div>
  );
}

function Tip({ active, payload, render }: { active?: boolean; payload?: any[]; render: (p: any) => React.ReactNode }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg bg-background px-3 py-2 text-xs shadow-lg ring-1 ring-border">{render(payload[0].payload)}</div>
  );
}

export function AgentActivityCharts({ daily, runs: runPoints }: { daily: DailyPoint[]; runs?: RunPoint[] }) {
  const [range, setRange] = useState<Range>(30);

  const data = useMemo(() => window(daily, range), [daily, range]);
  const prev = useMemo(() => window(daily, range, range), [daily, range]);

  const runs = sum(data.map((d) => d.totalRuns));
  const success = sum(data.map((d) => d.successRuns));
  const failed = sum(data.map((d) => d.failedRuns));
  const prevRuns = sum(prev.map((d) => d.totalRuns));

  const avgNow = runs > 0 ? sum(data.map((d) => d.latencyMs)) / runs : 0;
  const prevAvg = prevRuns > 0 ? sum(prev.map((d) => d.latencyMs)) / prevRuns : 0;
  // One dot per run inside the chosen range. Until the per-run data arrives, fall back to one dot per day.
  const windowStart = Date.parse(dayStr(range - 1));
  const dayAvgs = data
    .filter((d) => d.avgMs !== null)
    .map((d) => ({ x: d.x + 0.5, ms: d.avgMs as number, ok: d.failedRuns === 0, at: Date.parse(d.day), perRun: false }));
  const points = runPoints && runPoints.length > 0
    ? runPoints
        .map((r) => ({ x: (r.at - windowStart) / 86_400_000, ms: r.ms, ok: r.ok, at: r.at, perRun: true }))
        .filter((p) => p.x >= 0 && p.x <= range)
    : dayAvgs;
  const fastest = points.length ? Math.min(...points.map((p) => p.ms)) : null;
  const slowest = points.length ? Math.max(...points.map((p) => p.ms)) : null;

  const tickEvery = range === 7 ? 1 : range === 30 ? 6 : 8;
  const ticks = data.filter((d) => d.x % tickEvery === 0 || d.x === range - 1).map((d) => d.x);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card
        title={`Runs · last ${range} days`}
        value={runs.toLocaleString()}
        delta={<Delta pct={pctChange(runs, prevRuns)} />}
        range={range}
        onRange={setRange}
        legend={
          <>
            <LegendCard color={GREEN} label="Success · total" value={success.toLocaleString()} />
            <LegendCard color={RED} label="Failed · total" value={failed.toLocaleString()} />
          </>
        }
      >
        <ChartContainer config={runsConfig} className="h-52 w-full">
          <BarChart data={data} margin={{ left: -18, right: 4, top: 8 }} barCategoryGap={range === 45 ? "18%" : "28%"}>
            <CartesianGrid vertical={false} strokeDasharray="4 4" className="stroke-border" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval={tickEvery - 1}
              fontSize={11}
              tickMargin={8}
            />
            <YAxis tickLine={false} axisLine={false} allowDecimals={false} fontSize={11} width={40} />
            <ChartTooltip
              cursor={{ fill: "var(--muted)", opacity: 0.5 }}
              content={
                <Tip
                  render={(p) => (
                    <>
                      <p className="font-medium">{p.day}</p>
                      <p className="text-muted-foreground">
                        {p.successRuns} succeeded · {p.failedRuns} failed
                      </p>
                    </>
                  )}
                />
              }
            />
            <Bar dataKey="successRuns" stackId="r" fill={GREEN} radius={[0, 0, 6, 6]} />
            <Bar dataKey="failedRuns" stackId="r" fill={RED} radius={[6, 6, 0, 0]} />
          </BarChart>
        </ChartContainer>
      </Card>

      <Card
        title={`Latency · last ${range} days`}
        value={runs > 0 ? fmtSec(avgNow) : "—"}
        delta={<Delta pct={pctChange(avgNow, prevAvg)} goodWhenDown />}
        range={range}
        onRange={setRange}
        legend={
          <>
            <LegendCard color={PURPLE} label="Fastest run" value={fastest !== null ? fmtSec(fastest) : "—"} />
            <LegendCard color={LILAC} label="Average" value={runs > 0 ? fmtSec(avgNow) : "—"} />
            <LegendCard color={YELLOW} label="Slowest run" value={slowest !== null ? fmtSec(slowest) : "—"} />
          </>
        }
      >
        <ChartContainer config={{ avgMs: { label: "Avg latency", color: PURPLE } }} className="h-52 w-full">
          <AreaChart data={data} margin={{ left: 18, right: 18, top: 16, bottom: 0 }}>
            <defs>
              <linearGradient id="lat-stroke" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={YELLOW} />
                <stop offset="45%" stopColor={LILAC} />
                <stop offset="100%" stopColor={PURPLE} />
              </linearGradient>
              <linearGradient id="lat-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={YELLOW} stopOpacity={0.22} />
                <stop offset="45%" stopColor={LILAC} stopOpacity={0.12} />
                <stop offset="100%" stopColor={PURPLE} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval={tickEvery - 1}
              fontSize={11}
              tickMargin={8}
            />
            <YAxis hide domain={[(min: number) => Math.floor(min * 0.9), (max: number) => Math.ceil(max * 1.05)]} />
            <ChartTooltip
              cursor={{ stroke: "var(--border)", strokeDasharray: "3 3" }}
              content={({ active, payload }: any) =>
                active && payload?.length && payload[0].payload.avgMs !== null ? (
                  <div className="rounded-lg bg-neutral-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg dark:bg-white dark:text-neutral-900">
                    {fmtSec(payload[0].payload.avgMs)}
                    <span className="ml-1.5 font-normal opacity-60">{payload[0].payload.label}</span>
                  </div>
                ) : null
              }
            />
            <Area
              type="monotone"
              dataKey="avgMs"
              stroke="url(#lat-stroke)"
              strokeWidth={2.5}
              fill="url(#lat-fill)"
              connectNulls
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--background)", fill: LILAC }}
            />
          </AreaChart>
        </ChartContainer>
      </Card>
    </div>
  );
}
