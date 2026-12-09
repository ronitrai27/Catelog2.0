"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { GitCompareArrows, Plus, Check, Star } from "lucide-react";
import { tagById } from "@/lib/agent-tags";
import { uniqueModelIcons } from "@/lib/agent-display";
import type { CatalogAgent } from "@/lib/agent-search";
import { AgentLogo } from "../agent-logo";
import { api } from "../../../../../convex/_generated/api";
import { useCompare } from "./compare-store";

const MAX_SIMILAR = 5;
const MIN_SHARED = 2;

/** Right-hand panel: up to five catalog agents that share at least two tags with this one, best match first. */
export function SimilarAgents({ slug, tags, canCompare }: { slug: string; tags: string[]; canCompare: boolean }) {
  const catalog = useQuery(api.chefAgents.listForSearch) as CatalogAgent[] | undefined;
  const cmp = useCompare();

  const similar = React.useMemo(() => {
    const mine = new Set(tags);
    return (catalog ?? [])
      .filter((a) => a.slug !== slug)
      .map((a) => ({ a, shared: a.tags.filter((t) => mine.has(t)) }))
      .filter((x) => x.shared.length >= MIN_SHARED)
      .sort((x, y) => y.shared.length - x.shared.length || y.a.ratingAvg - x.a.ratingAvg || y.a.ratingCount - x.a.ratingCount)
      .slice(0, MAX_SIMILAR);
  }, [catalog, slug, tags]);

  return (
    <aside className="lg:sticky lg:top-4 lg:self-start">
      <h3 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-foreground">
        <GitCompareArrows className="size-4 text-primary" />
        Discover similar agents
      </h3>
      {catalog === undefined ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg border border-border bg-muted/40" />
          ))}
        </div>
      ) : similar.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
          No similar agents yet. Agents that share at least two categories with this one show up here.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {similar.map(({ a, shared }) => {
            const icons = uniqueModelIcons(a.models.map((id) => ({ id })));
            const on = cmp.has(a.slug);
            return (
              <li key={a.slug} className="group relative flex items-center gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary/40">
                <Link href={`/space/marketplace/${a.slug}`} className="absolute inset-0 rounded-lg" aria-label={a.name} />
                <AgentLogo name={a.name} logoUrl={a.logoUrl} className="size-10 text-sm" animated={false} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-foreground">{a.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Star className="size-3 fill-amber-400 text-amber-400" />
                    {a.ratingCount > 0 ? (
                      <>
                        <span className="font-medium tabular-nums text-foreground">{a.ratingAvg.toFixed(1)}</span>
                        <span>({a.ratingCount} review{a.ratingCount === 1 ? "" : "s"})</span>
                      </>
                    ) : (
                      "No reviews yet"
                    )}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {icons.length > 0 ? (
                      icons.map((i) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={i.src} src={i.src} alt={i.name} title={i.name} className={`size-3.5 ${i.theme ?? ""}`} />
                      ))
                    ) : (
                      <span>{a.selfHosted ? "Self-hosted" : "Model not listed"}</span>
                    )}
                    <span aria-hidden>·</span>
                    <span title={shared.map((t) => tagById(t)?.label ?? t).join(", ")}>{shared.length} shared tags</span>
                  </div>
                </div>
                {canCompare && !a.selfHosted && (
                  <button
                    type="button"
                    aria-label={on ? `Remove ${a.name} from comparison` : `Add ${a.name} to comparison`}
                    title={on ? "Remove from comparison" : "Add to comparison"}
                    onClick={() => (on ? cmp.remove(a.slug) : cmp.add({ slug: a.slug, name: a.name, logoUrl: a.logoUrl }))}
                    className={`relative z-10 flex size-7 shrink-0 items-center justify-center rounded-md border ${on ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:border-primary hover:text-primary"}`}
                  >
                    {on ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
