"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../../convex/_generated/api";
import { coerceManual, missingInputs } from "../../../../../convex/lib/pipelineIO";
import { fmtNum } from "./credit-badge";
import type { Step, StepStatus } from "./types";

const ACTIVE = new Set(["queued", "running"]);
const errText = (err: unknown, fallback: string) =>
  err instanceof ConvexError ? ((err.data as { message?: string })?.message ?? fallback) : err instanceof Error ? err.message : fallback;

/** What a saved pipeline stores per step: the form exactly as the user left it. */
export const toSaved = (s: Step) => ({ stepId: s.id, slug: s.agent.slug, mappingsJson: JSON.stringify(s.mappings), manualJson: JSON.stringify(s.manual) });

/** What a run receives per step: typed values, defaults filled in. */
const toRun = (s: Step) => ({ ...toSaved(s), manualJson: JSON.stringify(coerceManual(s.inputs, s.mappings, s.manual)) });

/** Fields the user must still fill on a step. */
export const missingFields = (s: Step) => missingInputs(s.inputs, s.mappings, s.manual);

/**
 * The pipeline runs on the server: this hook only starts it, follows it live and stops it. A refresh or a dropped
 * connection changes nothing: the run carries on, and re-attaches through `latestFor` once the page loads again.
 */
export function usePipelineRun({
  steps,
  setSteps,
  name,
  pipelineId,
  save,
  onAttach,
}: {
  steps: Step[];
  setSteps: React.Dispatch<React.SetStateAction<Step[]>>;
  name: string;
  pipelineId: string | null;
  /** Saves the pipeline (so a refresh can find its run) and returns its id. */
  save: () => Promise<string | null>;
  /** A run started or was found running: show its trace. */
  onAttach: (pipelineRunId: string) => void;
}) {
  const startPipeline = useAction(api.temporal.startPipeline);
  const cancelRun = useMutation(api.pipelineRuns.cancel);
  const [starting, setStarting] = useState(false);
  const [liveId, setLiveId] = useState<string | null>(null);

  // After a refresh: pick up this pipeline's run if it is still going
  const latest = useQuery(api.pipelineRuns.latestFor, pipelineId ? { pipelineId: pipelineId as never } : "skip");
  useEffect(() => {
    if (!liveId && latest && ACTIVE.has(latest.status)) {
      setLiveId(latest.id);
      onAttach(latest.id);
    }
  }, [latest, liveId, onAttach]);

  const detail = useQuery(api.pipelineRuns.detail, liveId ? { id: liveId as never } : "skip");

  // Mirror the server's step state onto the canvas cards
  useEffect(() => {
    if (!detail) return;
    const byId = new Map(detail.steps.map((s) => [s.stepId, s]));
    setSteps((all) => {
      if (!all.every((s) => byId.has(s.id))) return all; // the canvas was edited into another pipeline
      return all.map((s) => {
        const d = byId.get(s.id)!;
        const status = (d.status === "pending" ? "idle" : d.status) as StepStatus;
        return { ...s, status, runId: d.runId ?? undefined, charged: d.chargedCredits ?? undefined, error: d.error ?? undefined };
      });
    });
  }, [detail, setSteps]);

  // A toast per finished step, with what it charged. Steps already done when the page loaded don't toast again.
  const seen = useRef<{ runId: string | null; done: Set<string>; status: string | null }>({ runId: null, done: new Set(), status: null });
  useEffect(() => {
    if (!detail) return;
    const fresh = seen.current.runId !== detail.id;
    if (fresh) seen.current = { runId: detail.id, done: new Set(), status: detail.status };
    // The pipeline itself stopped (e.g. a step couldn't start): say why once
    if (!fresh && seen.current.status !== detail.status) {
      seen.current.status = detail.status;
      if (detail.status === "failed" && detail.error) toast.error(`Pipeline failed: ${detail.error}`);
      if (detail.status === "cancelled") toast("Pipeline stopped. Unused credits were released.");
      if (detail.status === "succeeded") toast.success(`Pipeline finished · ${fmtNum(detail.charged)} credits used`);
    }
    for (const s of detail.steps) {
      if ((s.status !== "succeeded" && s.status !== "failed") || seen.current.done.has(s.stepId)) continue;
      seen.current.done.add(s.stepId);
      if (fresh) continue;
      if (s.status === "succeeded") toast.success(`${s.agentName}: ${fmtNum(s.chargedCredits ?? 0)} credits charged`);
      else toast.error(`${s.agentName} failed`, { description: `${s.error ?? "Step failed"} · Nothing was charged for this step.` });
    }
  }, [detail]);

  const run = useCallback(async () => {
    if (starting) return;
    for (const s of steps) {
      const missing = missingFields(s);
      if (missing.length) return void toast.error(`${s.agent.name}: fill in ${missing.join(", ")}`);
    }
    setStarting(true);
    try {
      const savedId = await save();
      const { id } = await startPipeline({
        name,
        pipelineId: (savedId ?? undefined) as never,
        steps: steps.map(toRun),
        idempotencyKey: crypto.randomUUID(),
      });
      setSteps((all) => all.map((s) => ({ ...s, status: "idle", runId: undefined, charged: undefined, error: undefined })));
      setLiveId(id);
      onAttach(id);
    } catch (err) {
      toast.error(errText(err, "Could not start the pipeline."));
    } finally {
      setStarting(false);
    }
  }, [starting, steps, save, startPipeline, name, setSteps, onAttach]);

  const cancel = useCallback(async () => {
    if (!liveId) return;
    try {
      await cancelRun({ id: liveId as never });
      toast("Stopping the pipeline…");
    } catch (err) {
      toast.error(errText(err, "Could not stop the pipeline."));
    }
  }, [liveId, cancelRun]);

  /** Stop following the current run (another pipeline was opened). The run itself carries on on the server. */
  const detach = useCallback(() => setLiveId(null), []);

  // Between "started" and the first live update the run is already going: keep Run disabled
  const running = starting || (!!liveId && (detail === undefined || ACTIVE.has(detail.status)));
  return { run, cancel, detach, running, starting };
}
