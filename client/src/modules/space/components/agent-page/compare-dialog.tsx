"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { ArrowLeft, Check, Plus, Search, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { tagById } from "@/lib/agent-tags";
import { fmtDate, fmtMicros, schemaFields, uniqueModelIcons } from "@/lib/agent-display";
import type { CatalogAgent } from "@/lib/agent-search";
import { AgentLogo } from "../agent-logo";
import { api } from "../../../../../convex/_generated/api";
import { MAX_COMPARE, useCompare } from "./compare-store";

type Row = NonNullable<ReturnType<typeof useCompareData>>[number];

function useCompareData(slugs: string[], enabled: boolean) {
  return useQuery(api.agentPage.compareBySlugs, enabled && slugs.length >= 2 ? { slugs } : "skip");
}

function priceOf(p: any): string {
  if (!p) return "Not set";
  if (p.shape === "per_run") return `${fmtMicros(p.priceMicros)} / run${p.negotiable ? " (negotiable)" : ""}`;
  if (p.shape === "per_unit") return `${fmtMicros(p.pricePerUnitMicros)} / ${p.unitLabel}`;
  const v = (p.tiers as Array<{ priceMicros: number }>).map((t) => t.priceMicros);
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  return lo === hi ? `${fmtMicros(lo)} / run` : `${fmtMicros(lo)} – ${fmtMicros(hi)} / run`;
}

/** A comparable number for "lowest price" (per-run price, or the unit price). */
function priceKey(p: any): number | null {
  if (!p) return null;
  if (p.shape === "per_run") return p.priceMicros;
  if (p.shape === "per_unit") return p.pricePerUnitMicros;
  const v = (p.tiers as Array<{ priceMicros: number }>).map((t) => t.priceMicros);
  return v.length ? Math.min(...v) : null;
}

const successRate = (r: Row) => {
  const done = r.stats.successRuns + r.stats.failedRuns;
  return done > 0 ? (r.stats.successRuns / done) * 100 : null;
};
const avgLatency = (r: Row) => (r.stats.totalRuns > 0 ? r.stats.totalLatencyMs / r.stats.totalRuns : null);
const fmtLatency = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** Indexes holding the best value (ties included); none when fewer than two have a value. */
function best(values: Array<number | null>, dir: "max" | "min"): Set<number> {
  const have = values.map((v, i) => [v, i] as const).filter((x): x is readonly [number, number] => x[0] !== null);
  if (have.length < 2) return new Set();
  const target = dir === "max" ? Math.max(...have.map((x) => x[0])) : Math.min(...have.map((x) => x[0]));
  if (have.every((x) => x[0] === target)) return new Set();
  return new Set(have.filter((x) => x[0] === target).map((x) => x[1]));
}

function Section({ label, cols }: { label: string; cols: number }) {
  return (
    <TableRow className="bg-violet-100/70 hover:bg-violet-100/70 dark:bg-violet-500/15 dark:hover:bg-violet-500/15">
      <TableCell colSpan={cols + 1} className="py-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-300">
        {label}
      </TableCell>
    </TableRow>
  );
}

function Line({
  label,
  cells,
  highlight,
}: {
  label: string;
  cells: React.ReactNode[];
  highlight?: Set<number>;
}) {
  return (
    <TableRow>
      <TableCell className="sticky left-0 z-10 w-36 min-w-36 bg-background align-top text-xs font-medium text-muted-foreground">
        {label}
      </TableCell>
      {cells.map((c, i) => (
        <TableCell
          key={i}
          className={`min-w-52 align-top whitespace-normal text-xs ${highlight?.has(i) ? "font-semibold text-emerald-700 dark:text-emerald-400" : "text-foreground"}`}
        >
          {c}
          {highlight?.has(i) && <Check className="ml-1 inline size-3 align-[-1px]" aria-label="Best of the compared agents" />}
        </TableCell>
      ))}
    </TableRow>
  );
}

const dash = <span className="text-muted-foreground">—</span>;

function CompareTable({ rows }: { rows: Row[] }) {
  const n = rows.length;
  const ratings = rows.map((r) => (r.ratingCount > 0 ? r.ratingAvg : null));
  const success = rows.map(successRate);
  const latency = rows.map(avgLatency);
  const prices = rows.map((r) => priceKey(r.pricing));
  const runs = rows.map((r) => (r.stats.totalRuns > 0 ? r.stats.totalRuns : null));

  return (
    <div className="overflow-auto rounded-lg border border-border">
      <Table className="border-collapse">
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 z-20 w-36 min-w-36 bg-background" />
            {rows.map((r) => (
              <TableHead key={r.slug} className="min-w-52 whitespace-normal py-3 align-top">
                <Link href={`/space/marketplace/${r.slug}`} className="flex items-center gap-2.5 hover:underline">
                  <AgentLogo name={r.name} logoUrl={r.logoUrl} className="size-9 text-sm" animated={false} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-foreground">{r.name}</span>
                    <span className="block text-[11px] font-normal text-muted-foreground">by {r.ownerName}</span>
                  </span>
                </Link>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          <Section label="Overview" cols={n} />
          <Line label="Description" cells={rows.map((r) => <span key={r.slug} className="line-clamp-4 leading-snug">{r.description || dash}</span>)} />
          <Line
            label="Categories"
            cells={rows.map((r) => (
              <span key={r.slug} className="flex flex-wrap gap-1">
                {r.tags.map((t) => (
                  <span key={t} className="rounded-full border border-border px-2 py-0.5 text-[10px]">
                    {tagById(t)?.label ?? t}
                  </span>
                ))}
              </span>
            ))}
          />
          <Line
            label="Models"
            cells={rows.map((r) => {
              const icons = uniqueModelIcons(r.models);
              return r.models.length === 0 ? (
                dash
              ) : (
                <span key={r.slug} className="flex flex-col gap-1">
                  {icons.length > 0 && (
                    <span className="flex gap-1.5">
                      {icons.map((i) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={i.src} src={i.src} alt={i.name} title={i.name} className={`size-4 ${i.theme ?? ""}`} />
                      ))}
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-muted-foreground">{r.models.map((m) => m.id).join(", ")}</span>
                </span>
              );
            })}
          />
          <Line label="Version" cells={rows.map((r) => `v${r.version}`)} />
          <Line label="Listed" cells={rows.map((r) => fmtDate(r.createdAt))} />

          <Section label="Pricing" cols={n} />
          <Line label="Price" cells={rows.map((r) => priceOf(r.pricing))} highlight={best(prices, "min")} />

          <Section label="Reputation & performance" cols={n} />
          <Line
            label="Rating"
            cells={rows.map((r) =>
              r.ratingCount > 0 ? (
                <span key={r.slug} className="inline-flex items-center gap-1 tabular-nums">
                  <Star className="size-3 fill-amber-400 text-amber-400" />
                  {r.ratingAvg.toFixed(1)}
                  <span className="font-normal text-muted-foreground">({r.ratingCount})</span>
                </span>
              ) : (
                <span key={r.slug} className="text-muted-foreground">No reviews yet</span>
              ),
            )}
            highlight={best(ratings, "max")}
          />
          <Line label="Total runs" cells={rows.map((r) => (r.stats.totalRuns > 0 ? r.stats.totalRuns.toLocaleString() : "No runs yet"))} highlight={best(runs, "max")} />
          <Line label="Success rate" cells={success.map((v) => (v === null ? dash : `${v.toFixed(1)}%`))} highlight={best(success, "max")} />
          <Line label="Avg. latency" cells={latency.map((v) => (v === null ? dash : fmtLatency(v)))} highlight={best(latency, "min")} />

          <Section label="Capabilities" cols={n} />
          <Line
            label="Key capabilities"
            cells={rows.map((r) =>
              r.keyCapabilities.length === 0 ? (
                dash
              ) : (
                <ul key={r.slug} className="space-y-1">
                  {r.keyCapabilities.map((c: string) => (
                    <li key={c} className="flex items-start gap-1.5 leading-snug">
                      <Check className="mt-0.5 size-3 shrink-0 text-emerald-600" />
                      {c}
                    </li>
                  ))}
                </ul>
              ),
            )}
          />

          <Section label="Interface" cols={n} />
          {(["Input", "Output"] as const).map((k) => (
            <Line
              key={k}
              label={`${k} fields`}
              cells={rows.map((r) => {
                const f = schemaFields(k === "Input" ? r.inputSchemaJson : r.outputSchemaJson);
                return f.length === 0 ? (
                  dash
                ) : (
                  <ul key={r.slug} className="space-y-0.5">
                    {f.map((x) => (
                      <li key={x.name} className="font-mono text-[11px]">
                        {x.name}
                        <span className="text-muted-foreground">
                          {" "}
                          · {x.type}
                          {k === "Input" && x.required ? " · required" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                );
              })}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Picker: up to three slots plus a searchable list of marketplace agents (self-hosted listings are left out). */
function Picker({ onCompare }: { onCompare: () => void }) {
  const cmp = useCompare();
  const catalog = useQuery(api.chefAgents.listForSearch) as CatalogAgent[] | undefined;
  const [q, setQ] = React.useState("");
  const shown = React.useMemo(() => {
    const term = q.trim().toLowerCase();
    return (catalog ?? [])
      .filter((a) => !a.selfHosted)
      .filter((a) => !term || a.name.toLowerCase().includes(term) || a.tags.some((t) => (tagById(t)?.label ?? t).toLowerCase().includes(term)))
      .sort((a, b) => b.ratingAvg - a.ratingAvg)
      .slice(0, 30);
  }, [catalog, q]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: MAX_COMPARE }, (_, i) => {
          const it = cmp.items[i];
          return it ? (
            <div key={it.slug} className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 p-2">
              <AgentLogo name={it.name} logoUrl={it.logoUrl} className="size-8 text-xs" animated={false} />
              <span className="min-w-0 flex-1 truncate text-xs font-medium">{it.name}</span>
              <button type="button" aria-label={`Remove ${it.name}`} onClick={() => cmp.remove(it.slug)} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <div key={i} className="flex h-12 items-center justify-center rounded-lg border border-dashed border-border text-[11px] text-muted-foreground">
              Slot {i + 1}
            </div>
          );
        })}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search agents to add" className="pl-8" />
      </div>

      <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border scrollbar-thin">
        {!catalog ? (
          <li className="flex justify-center p-6"><Spinner /></li>
        ) : shown.length === 0 ? (
          <li className="p-6 text-center text-xs text-muted-foreground">No agents match.</li>
        ) : (
          shown.map((a) => {
            const on = cmp.has(a.slug);
            return (
              <li key={a.slug} className="flex items-center gap-3 px-3 py-2">
                <AgentLogo name={a.name} logoUrl={a.logoUrl} className="size-8 text-xs" animated={false} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{a.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {a.ratingCount > 0 ? `★ ${a.ratingAvg.toFixed(1)} (${a.ratingCount})` : "No reviews yet"}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={on ? "secondary" : "outline"}
                  disabled={!on && cmp.full}
                  onClick={() => (on ? cmp.remove(a.slug) : cmp.add({ slug: a.slug, name: a.name, logoUrl: a.logoUrl }))}
                >
                  {on ? <><Check className="size-3.5" /> Added</> : <><Plus className="size-3.5" /> Add</>}
                </Button>
              </li>
            );
          })
        )}
      </ul>

      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{cmp.items.length} of {MAX_COMPARE} selected · pick at least 2</span>
        <div className="flex gap-2">
          {cmp.items.length > 0 && <Button variant="ghost" size="sm" onClick={cmp.clear}>Clear</Button>}
          <Button size="sm" disabled={cmp.items.length < 2} onClick={onCompare}>Compare {cmp.items.length >= 2 ? cmp.items.length : ""} agents</Button>
        </div>
      </div>
    </div>
  );
}

/** One dialog for both steps; mounted once per agent page and driven by the shared compare store. */
export function CompareDialog() {
  const cmp = useCompare();
  const slugs = cmp.items.map((i) => i.slug);
  const data = useCompareData(slugs, cmp.open && cmp.view);
  // keep the order the person picked; drop any that came back missing (archived, self-hosted)
  const rows = data ? slugs.map((s) => data.find((d) => d.slug === s)).filter((r): r is Row => !!r) : undefined;
  const view = cmp.view && cmp.items.length >= 2;

  return (
    <Dialog open={cmp.open} onOpenChange={(o) => cmp.setOpen(o, o && cmp.view)}>
      <DialogContent className={view ? "sm:max-w-6xl" : "sm:max-w-xl"}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {view && (
              <Button variant="ghost" size="icon-sm" aria-label="Back to selection" onClick={() => cmp.setView(false)}>
                <ArrowLeft className="size-4" />
              </Button>
            )}
            {view ? "Compare agents" : "Choose agents to compare"}
          </DialogTitle>
          <DialogDescription>
            {view
              ? "Figures come from live platform data. A tick marks the strongest value in each row."
              : `Add up to ${MAX_COMPARE} marketplace agents and see them side by side.`}
          </DialogDescription>
        </DialogHeader>
        {view ? (
          rows === undefined ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : rows.length < 2 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Some of these agents are no longer available to compare. Go back and pick again.
            </p>
          ) : (
            <div className="max-h-[70vh] overflow-auto"><CompareTable rows={rows} /></div>
          )
        ) : (
          <Picker onCompare={() => cmp.setView(true)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
