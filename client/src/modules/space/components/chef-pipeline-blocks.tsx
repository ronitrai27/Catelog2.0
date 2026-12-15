"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useQuery } from "convex/react";
import { Check, PanelRightOpen, Star, Workflow } from "lucide-react";
import { Credits, HOLD_HINT } from "./pipeline/credit-badge";
import { IsoInputIcon } from "./pipeline/pipeline-flow";
import { pipelineSelectionMessage } from "@/chef/tools/selection";
import { api } from "../../../../convex/_generated/api";
import { AgentLogo } from "./agent-logo";
import { usePipelinePanel } from "./chef-pipeline-context";

export type PipePickAgent = {
  slug: string;
  name: string;
  logoUrl?: string;
  ratingAvg: number;
  ratingCount: number;
  models: { id: string; provider?: string }[];
  fit?: string;
};
export type PipePickStep = { role: string; agents: PipePickAgent[] };

/**
 * pipeline_find_agents' picker: one row per step, one pick per row. Confirm sends every pick, in order, with its slug
 * ("Selected for the pipeline: 1. "Lead Scout" (lead-scout) ..."), so Chef builds exactly what was picked.
 * A step with no agent is shown, not hidden, and is left out of the pipeline.
 */
export function PipelinePicker({ steps, onConfirm }: { steps: PipePickStep[]; onConfirm: (message: string) => void }) {
  // best per step by default, but never the same agent preselected for two steps
  const [picked, setPicked] = useState<(string | null)[]>(() => {
    const used = new Set<string>();
    return steps.map((s) => {
      const a = s.agents.find((x) => !used.has(x.slug));
      if (a) used.add(a.slug);
      return a?.slug ?? null;
    });
  });
  const [locked, setLocked] = useState(false);
  const chosen = steps.flatMap((s, i) => {
    const a = s.agents.find((x) => x.slug === picked[i]);
    return a ? [{ name: a.name, slug: a.slug }] : [];
  });
  const complete = steps.every((s, i) => s.agents.length === 0 || picked[i]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="flex w-full min-w-0 max-w-full flex-col gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
        <Workflow className="size-3.5 text-neutral-700 dark:text-neutral-300" /> Pick one agent per step
      </div>
      {steps.map((s, i) => (
        <div key={`${i}-${s.role}`} role="radiogroup" aria-label={`Step ${i + 1}: ${s.role}`} className="flex min-w-0 flex-col gap-1.5">
          <span className="px-1 text-[11px] font-medium text-muted-foreground">
            <span className="mr-1.5 inline-flex size-4 items-center justify-center rounded-full bg-neutral-900 text-[10px] text-white dark:bg-white dark:text-neutral-900">{i + 1}</span>
            <span className="capitalize">{s.role}</span>
          </span>
          {s.agents.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-2 text-[11px] text-muted-foreground">No hosted agent found for this step.</p>
          ) : (
            <div className="scrollbar-thin -mx-1 flex min-w-0 snap-x snap-mandatory flex-nowrap gap-2 overflow-x-scroll px-1 pb-1.5">
              {s.agents.map((a) => {
                const on = picked[i] === a.slug;
                return (
                  <button
                    key={a.slug}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={locked && !on}
                    // one agent, one step: picking it here takes it out of any other step
                    onClick={() => !locked && setPicked((p) => p.map((x, k) => (k === i ? a.slug : x === a.slug ? null : x)))}
                    className={`flex w-[230px] shrink-0 snap-start flex-col gap-2 rounded-lg border bg-white p-2.5 text-left transition-all dark:bg-neutral-950 ${
                      on ? "border-neutral-900 ring-1 ring-neutral-900/15 dark:border-white dark:ring-white/20" : "border-neutral-200 hover:border-neutral-400 dark:border-neutral-800 dark:hover:border-neutral-600"
                    } ${locked && !on ? "opacity-40" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <AgentLogo name={a.name} logoUrl={a.logoUrl} className="size-7 shrink-0 text-xs" />
                        <span className="truncate text-xs font-medium tracking-tight">{a.name}</span>
                      </div>
                      <span className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${on ? "border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900" : "border-neutral-300 dark:border-neutral-700"}`}>
                        {on && <Check className="size-3" strokeWidth={3} />}
                      </span>
                    </div>
                    <span className="flex items-center gap-1 text-[11px] tabular-nums">
                      <Star className="size-3 fill-amber-400 text-amber-400" strokeWidth={1.5} />
                      {a.ratingAvg.toFixed(1)} <span className="text-muted-foreground">({a.ratingCount})</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
      <div className="flex items-center justify-end gap-2">
        {!locked && <span className="text-[11px] text-muted-foreground">{chosen.length} of {steps.length} steps picked</span>}
        <button
          type="button"
          disabled={!complete || chosen.length === 0 || locked}
          onClick={() => {
            setLocked(true);
            onConfirm(pipelineSelectionMessage(chosen));
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
        >
          {locked ? (
            <>
              <Check className="size-3.5" /> Building
            </>
          ) : (
            "Build pipeline"
          )}
        </button>
      </div>
    </motion.div>
  );
}

/** The small inline card for the chat's pipeline: live step count, missing fields, total credits, and Open (the panel). */
export function PipelineChip({ pipelineId, runReady }: { pipelineId: string; runReady?: boolean }) {
  const { open } = usePipelinePanel();
  const s = useQuery(api.pipelines.summary, { pipelineId: pipelineId as never });
  const view = s?.ok ? s.pipeline : null;
  const missing = view ? view.steps.reduce((n, st) => n + st.missing.length, 0) : 0;
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      onClick={() => open(pipelineId)}
      className="flex w-full max-w-md items-center gap-3 rounded-sm border border-neutral-200 bg-white px-3 py-2.5 text-left text-neutral-950 transition-colors hover:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:hover:border-neutral-600"
    >
      <IsoInputIcon className="size-8 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium">{view?.name ?? "Pipeline"}</span>
        <span className="flex flex-wrap items-center gap-x-1.5 text-[11px]">
          {!view ? (
            s === undefined ? "Loading…" : "Not found"
          ) : (
            <>
              <span>
                {view.steps.length} step{view.steps.length === 1 ? "" : "s"}
              </span>
              <span>·</span>
              <span>{view.ready ? "ready" : missing ? `${missing} field${missing === 1 ? "" : "s"} missing` : (view.steps.find((st) => st.problem)?.problem ?? "not ready")}</span>
              {view.maxCredits !== null && (
                <>
                  <span>·</span>
                  <Credits value={view.maxCredits} title={HOLD_HINT} />
                </>
              )}
            </>
          )}
        </span>
      </span>
      <span className="inline-flex items-center gap-1 text-[11px] font-medium">
        <PanelRightOpen className="size-3.5" /> {runReady && view?.ready ? "Open to run" : "Open"}
      </span>
    </motion.button>
  );
}
