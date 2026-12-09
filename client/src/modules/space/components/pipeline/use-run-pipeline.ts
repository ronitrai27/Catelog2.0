"use client";

import { useConvex } from "convex/react";
import { ConvexError } from "convex/values";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../../convex/_generated/api";
import { resolveInput, type FlatField } from "../../../../../convex/lib/pipelineIO";
import { editableInputs, type Step } from "./types";

const POLL_MS = 1500;
const TERMINAL = new Set(["succeeded", "failed", "cancelled"]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));

/** Typed text -> the value its schema expects. */
function coerce(f: FlatField, raw: string): unknown {
  if (f.type === "number") return raw.trim() === "" ? undefined : Number(raw);
  if (f.type === "boolean") return raw === "true";
  if (f.sem === "json") {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

/** Fields the user must still fill: required, no default, no mapped source, nothing typed. */
export function missingFields(step: Step): string[] {
  return editableInputs(step.inputs)
    .filter((f) => f.required && !f.hasDefault)
    .filter((f) => !step.mappings.some((m) => m.input === f.path && m.source) && !(step.manual[f.path] ?? "").trim())
    .map((f) => f.key);
}

/**
 * Runs the pipeline one step at a time, in the browser. Every step is a normal run (hold, start, workflow), so it
 * is billed, traced and listed under Runs exactly like a single-agent run. After each successful step a toast
 * shows what was charged. Stops at the first failure. The tab has to stay open while it runs.
 */
export function useRunPipeline(
  steps: Step[],
  patch: (id: string, p: Partial<Step>) => void,
  name: string,
  onStarted: (pipelineRunId: string) => void,
) {
  const convex = useConvex();
  const [running, setRunning] = useState(false);
  const cancelled = useRef(false);

  const run = useCallback(async () => {
    if (running) return;
    for (const s of steps) {
      const missing = missingFields(s);
      if (missing.length) {
        toast.error(`${s.agent.name}: fill in ${missing.join(", ")}`);
        return;
      }
    }
    // Cheap pre-check so a pipeline never starts a step it cannot pay for
    const need = steps.reduce((sum, s) => sum + (s.agent.minMicros ?? 0) * 1.12, 0) / 10_000;
    try {
      const w = await convex.query(api.wallet.getWallet, {});
      const available = w.credits - w.escrow;
      if (available < need) {
        toast.error(`Not enough credits: at least ${fmt(Math.ceil(need))} needed, ${fmt(Math.max(0, Math.floor(available)))} available.`);
        return;
      }
    } catch {
      /* the hold on each step is the real check */
    }

    cancelled.current = false;
    setRunning(true);
    for (const s of steps) patch(s.id, { status: "idle", error: undefined, runId: undefined, charged: undefined });
    const outputs: Record<string, unknown> = {};

    // Saved before the first step starts, so History shows it live. A failure here must not block the run.
    let pipelineRunId: string | null = null;
    try {
      pipelineRunId = (await convex.mutation(api.pipelineRuns.start, {
        name,
        steps: steps.map((s) => ({ stepId: s.id, agentSlug: s.agent.slug, agentName: s.agent.name, logoUrl: s.agent.logoUrl ?? undefined })),
      })) as string;
      onStarted(pipelineRunId);
    } catch {
      toast.error("Could not save this run to History. Running anyway.");
    }
    const record = (stepId: string, p: { status?: string; runId?: string; error?: string }) => {
      if (!pipelineRunId) return;
      void convex.mutation(api.pipelineRuns.setStep, { id: pipelineRunId as never, stepId, ...(p as object) } as never).catch(() => {});
    };
    let outcome: "succeeded" | "failed" = "succeeded";

    try {
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        patch(step.id, { status: "running" });
        record(step.id, { status: "running" });
        try {
          const manual: Record<string, unknown> = {};
          for (const f of editableInputs(step.inputs)) {
            const raw = step.manual[f.path];
            if (raw !== undefined && raw !== "") manual[f.path] = coerce(f, raw);
            else if (f.hasDefault && !step.mappings.some((m) => m.input === f.path && m.source)) manual[f.path] = f.defaultValue;
          }
          const input = resolveInput(step.mappings, outputs, manual);

          const held = await convex.mutation(api.runs.hold, { slug: step.agent.slug });
          patch(step.id, { runId: held.runId });
          record(step.id, { runId: held.runId });
          const where: { ip?: string | null; region?: string | null } = await fetch("/api/client-info", { cache: "no-store" })
            .then((r) => r.json())
            .catch(() => ({}));
          await convex.action(api.temporal.start, {
            runId: held.runId as never,
            inputJson: JSON.stringify(input),
            clientIp: where.ip ?? undefined,
            clientRegion: where.region ?? undefined,
          });

          let final: Awaited<ReturnType<typeof readRun>> = null;
          const deadline = Date.now() + 15 * 60_000;
          while (Date.now() < deadline) {
            await sleep(POLL_MS);
            final = await readRun(held.runId);
            if (final && TERMINAL.has(final.status)) break;
          }
          if (!final || final.status !== "succeeded") {
            throw new Error(final?.error?.message ?? (final?.status === "cancelled" ? "The run was cancelled." : "The run did not finish."));
          }

          let out: unknown = {};
          try {
            out = final.outputJson ? JSON.parse(final.outputJson) : {};
          } catch {
            /* keep {} */
          }
          outputs[step.id] = out;
          const charged = final.chargedCredits ?? 0;
          patch(step.id, { status: "succeeded", charged });
          record(step.id, { status: "succeeded" });
          toast.success(`${step.agent.name}: ${fmt(charged)} credits charged`);
        } catch (err) {
          const message =
            err instanceof ConvexError ? ((err.data as { message?: string })?.message ?? "Step failed") : err instanceof Error ? err.message : "Step failed";
          patch(step.id, { status: "failed", error: message });
          record(step.id, { status: "failed", error: message });
          for (const rest of steps.slice(i + 1)) {
            patch(rest.id, { status: "skipped" });
            record(rest.id, { status: "skipped" });
          }
          outcome = "failed";
          toast.error(`${step.agent.name} failed: ${message}`, { description: "Nothing was charged for this step." });
          return;
        }
      }
    } finally {
      if (pipelineRunId) void convex.mutation(api.pipelineRuns.finish, { id: pipelineRunId as never, status: outcome }).catch(() => {});
      setRunning(false);
    }

    function readRun(runId: string) {
      return convex.query(api.runs.get, { runId: runId as never });
    }
  }, [convex, patch, running, steps, name, onStarted]);

  return { run, running };
}
