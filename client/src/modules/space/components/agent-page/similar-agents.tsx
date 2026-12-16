"use client";

import React from "react";
import Link from "next/link";
import { GitCompareArrows, Plus, Check, Star } from "lucide-react";
import { tagById } from "@/lib/agent-tags";
import { uniqueModelIcons } from "@/lib/agent-display";
import type { SimilarAgent } from "@/modules/space/catalog/similar-agents";
import { AgentLogo } from "../agent-logo";
import { useCompare } from "./compare-store";

/** Right-hand panel: up to five catalog agents that share at least two tags with this one, best match first. */
export function SimilarAgents({ similar, canCompare }: { similar: SimilarAgent[]; canCompare: boolean }) {
  const cmp = useCompare();

  return (
    <aside className="lg:sticky lg:top-4 lg:self-start">
      <h3 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-foreground">
        <GitCompareArrows className="size-4 text-primary" />
        Discover similar agents
      </h3>
      {similar.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
          No similar agents yet. Agents that share at least two categories with this one show up here.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {similar.map((a) => {
            const { shared } = a;
            const icons = uniqueModelIcons(a.models);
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
                    onClick={() => (on ? cmp.remove(a.slug) : cmp.add({ slug: a.slug, name: a.name, logoUrl: a.logoUrl ?? undefined }))}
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
