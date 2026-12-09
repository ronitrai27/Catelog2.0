"use client";

import React from "react";
import { GitCompareArrows, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AgentLogo } from "../agent-logo";
import { CompareDialog } from "./compare-dialog";
import { MAX_COMPARE, useCompare, type CompareItem } from "./compare-store";

/** Header button next to Run: adds this agent to the comparison and opens the picker. Marketplace agents only. */
export function CompareButton({ agent }: { agent: CompareItem }) {
  const cmp = useCompare();
  const n = cmp.items.length;
  return (
    <Button
      size="lg"
      variant="outline"
      className="gap-2"
      onClick={() => {
        cmp.add(agent);
        cmp.setOpen(true);
      }}
    >
      <GitCompareArrows className="size-4" />
      Compare
      {n > 0 && (
        <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground tabular-nums">
          {n}
        </span>
      )}
    </Button>
  );
}

/** Floating tray while agents are picked; also hosts the one dialog for the page. */
export function CompareBar() {
  const cmp = useCompare();
  return (
    <>
      {cmp.items.length > 0 && !cmp.open && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="flex max-w-full items-center gap-3 rounded-xl border border-border bg-popover px-3 py-2 shadow-lg ring-1 ring-foreground/5">
            <ul className="flex items-center gap-2">
              {cmp.items.map((i) => (
                <li key={i.slug} className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 py-1 pl-1.5 pr-1">
                  <AgentLogo name={i.name} logoUrl={i.logoUrl} className="size-5 text-[10px]" animated={false} />
                  <span className="max-w-28 truncate text-xs font-medium">{i.name}</span>
                  <button type="button" aria-label={`Remove ${i.name}`} onClick={() => cmp.remove(i.slug)} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                    <X className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
            <span className="hidden text-[11px] text-muted-foreground sm:inline">{cmp.items.length}/{MAX_COMPARE}</span>
            <Button size="sm" variant="ghost" onClick={cmp.clear}>Clear</Button>
            <Button size="sm" onClick={() => cmp.setOpen(true, cmp.items.length >= 2)}>
              {cmp.items.length >= 2 ? "Compare" : "Add another"}
            </Button>
          </div>
        </div>
      )}
      <CompareDialog />
    </>
  );
}
