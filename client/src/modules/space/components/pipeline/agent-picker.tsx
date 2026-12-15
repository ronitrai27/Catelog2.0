"use client";

import { useQuery } from "convex/react";
import { Search, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PLATFORM_FEE_RATE, microsToCredits } from "@/lib/agent-display";
import { cn } from "cn";
import { api } from "../../../../../convex/_generated/api";
import { compat, flattenSchema, type Compat, type FlatField, type Tier } from "../../../../../convex/lib/pipelineIO";
import { AgentLogo } from "../agent-logo";
import { CreditBadge } from "./credit-badge";
import { stepPrice } from "../../../../../convex/lib/pipelinePrice";
import type { AgentCard, Step } from "./types";

const PAGE = 8;
const TIER_LABEL: Record<Tier, string> = {
  direct: "Fits directly",
  coercible: "Fits with a small transform",
  needs_input: "Needs a value from you",
  incompatible: "Cannot take this output",
};
const TIER_ORDER: Tier[] = ["direct", "coercible", "needs_input", "incompatible"];

export const creditsFor = (micros: number | null) =>
  micros == null ? null : microsToCredits(micros + Math.round(micros * PLATFORM_FEE_RATE));

/** What a step costs as it is filled in now. Per-unit agents follow their count; the others show their cheapest price. */
export const stepCredits = (s: Step) =>
  s.agent.unitPlan ? stepPrice(s.agent.unitPlan, s.mappings, s.manual, s.agent.inputSchemaJson).credits : creditsFor(s.agent.minMicros);

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

type Scored = { card: AgentCard; inputs: FlatField[]; outputs: FlatField[]; compat: Compat | null };

/**
 * Picks the first agent (`upstream` empty) or the next one. Never loads the catalog: the server returns at most a few
 * dozen hosted agents per query (inverted index or text search), and only PAGE rows are rendered at a time.
 */
export function AgentPicker({
  open,
  onOpenChange,
  upstream,
  excludeIds,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Output fields available so far (paths already prefixed with their step id). Empty = choosing the first agent. */
  upstream: FlatField[];
  excludeIds: string[];
  onPick: (card: AgentCard, inputs: FlatField[], outputs: FlatField[], result: Compat | null) => void;
}) {
  const first = upstream.length === 0;
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [showAll, setShowAll] = useState(false);
  const dq = useDebounced(q, 250);

  useEffect(() => {
    if (open) {
      setQ("");
      setShown(PAGE);
      setShowAll(false);
    }
  }, [open]);
  useEffect(() => setShown(PAGE), [dq, showAll]);

  const provides = useMemo(() => [...new Set(upstream.map((f) => f.sem))], [upstream]);
  const search = dq.trim().length >= 2 ? dq.trim() : undefined;

  const starters = useQuery(api.pipeline.starters, open && first ? { q: search, limit: 24 } : "skip");
  const next = useQuery(
    api.pipeline.candidates,
    open && !first ? { q: search, provides, exclude: excludeIds, limit: 24 } : "skip",
  );
  const rows = (first ? starters : next) as AgentCard[] | undefined;

  const scored: Scored[] = useMemo(() => {
    if (!rows) return [];
    return rows.map((card) => {
      const inputs = flattenSchema(card.inputSchemaJson, "in");
      const outputs = flattenSchema(card.outputSchemaJson, "out");
      return { card, inputs, outputs, compat: first ? null : compat(upstream, inputs) };
    });
  }, [rows, upstream, first]);

  const grouped = useMemo(() => {
    const g = new Map<Tier, Scored[]>();
    for (const s of scored) {
      const tier = s.compat?.tier ?? "direct";
      g.set(tier, [...(g.get(tier) ?? []), s]);
    }
    for (const list of g.values()) list.sort((a, b) => (b.compat?.score ?? 0) - (a.compat?.score ?? 0) || b.card.ratingAvg - a.card.ratingAvg);
    return g;
  }, [scored]);

  const visibleTiers = TIER_ORDER.filter((t) => (showAll || t !== "incompatible") && grouped.has(t));
  const flat = visibleTiers.flatMap((t) => grouped.get(t)!.map((s) => ({ tier: t, s })));
  const page = flat.slice(0, shown);
  const hidden = grouped.get("incompatible")?.length ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] w-full max-w-xl flex-col gap-3 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="px-5 pt-5">
          <DialogTitle>{first ? "Choose the first agent" : "Add the next agent"}</DialogTitle>
          <DialogDescription>
            {first
              ? "Its input becomes the pipeline input."
              : "Agents that can take what the pipeline has produced so far, best fit first."}
          </DialogDescription>
        </DialogHeader>
        <div className="relative px-5">
          <Search className="pointer-events-none absolute left-8 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search agents by name, task or tag"
            className="h-9 pl-9"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {rows === undefined ? (
            <div className="grid place-items-center py-12">
              <Spinner />
            </div>
          ) : flat.length === 0 ? (
            <div className="px-3 py-12 text-center">
              <p className="text-sm font-medium">{search ? "No matching agents" : "No agents fit here yet"}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {hidden > 0 ? `${hidden} found, but none can take this output.` : "Try a different search."}
              </p>
            </div>
          ) : (
            page.map(({ tier, s }, i) => (
              <div key={s.card.id}>
                {(i === 0 || page[i - 1].tier !== tier) && !first && (
                  <p className="px-2 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    {TIER_LABEL[tier]}
                  </p>
                )}
                <PickRow s={s} tier={tier} first={first} onPick={() => onPick(s.card, s.inputs, s.outputs, s.compat)} />
              </div>
            ))
          )}
          {flat.length > shown && (
            <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({flat.length - shown})
            </Button>
          )}
        </div>

        {!first && hidden > 0 && (
          <div className="flex items-center justify-between border-t border-border px-5 py-2.5 text-xs text-muted-foreground">
            <span>{hidden} hidden: no input can take this output</span>
            <button type="button" className="font-medium text-foreground underline-offset-2 hover:underline" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Hide them" : "Show all"}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PickRow({ s, tier, first, onPick }: { s: Scored; tier: Tier; first: boolean; onPick: () => void }) {
  const credits = creditsFor(s.card.minMicros);
  const chips = (s.compat?.mappings ?? []).filter((m) => m.source).slice(0, 2);
  const disabled = tier === "incompatible";
  return (
    <button
      type="button"
      onClick={onPick}
      className={cn(
        "flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-muted",
        disabled && "opacity-60",
      )}
    >
      <AgentLogo name={s.card.name} logoUrl={s.card.logoUrl} className="size-9 text-sm" animated={false} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{s.card.name}</span>
          {s.card.ratingAvg > 0 && (
            <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground">
              <Star className="size-3 fill-current" />
              {s.card.ratingAvg.toFixed(1)}
            </span>
          )}
          {credits !== null && <CreditBadge value={credits} className="ml-auto" />}
        </span>
        <span className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{s.card.description}</span>
        {!first && (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {chips.map((m) => (
              <span key={m.input} className="rounded-md bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                {m.source!.split(".").slice(1).join(".")} → {m.input}
              </span>
            ))}
            {s.compat && s.compat.unfilled.length > 0 && (
              <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                you provide: {s.compat.unfilled.slice(0, 2).join(", ")}
              </span>
            )}
          </span>
        )}
      </span>
    </button>
  );
}
