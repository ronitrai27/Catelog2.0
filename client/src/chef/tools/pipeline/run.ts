import { z } from "zod";
import type { Id } from "../../../../convex/_generated/dataModel";
import { api } from "../../../../convex/_generated/api";
import { ACTIVE_RUN, NO_PIPELINE, PLAN, fail, isFail, pid, readPipeline, request, thrown, warn, type PipeResult } from "./shared";
import { untrusted } from "../untrusted";

export const PipelineRunArgs = z.object({ plan: z.string().max(240).default("").describe(PLAN("that you are putting the Run button up").description) });
export const PipelineStopArgs = z.object({ plan: z.string().max(240).default("").describe(PLAN("that you are stopping the pipeline").description) });
export const PipelineResultsArgs = z.object({
  plan: z.string().max(240).default("").describe(PLAN("whose results you are reading").description),
  detail: z.enum(["short", "full"]).default("short").describe('"full" only when the user wants the outputs themselves in detail; "short" for a summary or status.'),
});

const credits = (n: number) => Math.round(n * 100) / 100;

/**
 * pipeline_run: starts NOTHING. Checks the pipeline is complete and puts "Run · up to X credits" on its card; only the
 * user's click starts it (temporal.startSaved) and holds credits. Refuses while a run is still going.
 */
export async function pipelineRun(rawArgs: unknown): Promise<PipeResult> {
  const req = request("pipeline_run");
  if (isFail(req)) return req;
  if (!req.pipelineId) return NO_PIPELINE;
  if (!PipelineRunArgs.safeParse(rawArgs).success) return fail("The pipeline_run call was invalid. Call it with only a plan line.");
  const pipelineId = req.pipelineId;
  try {
    const [view, latest] = await Promise.all([readPipeline(req, pipelineId), req.convex.query(api.pipelineRuns.latestFor, { pipelineId: pid(pipelineId) })]);
    if (!view) return fail("This chat's pipeline was deleted. Start a new one with pipeline_edit new: true.");
    if (latest && ACTIVE_RUN.has(latest.status)) {
      return { ok: true, text: "This pipeline is already running. Do not start another: say so, and offer pipeline_stop or to read the results when it ends.", card: { pipelineId } };
    }
    if (!view.ready) {
      const needs = view.steps.filter((s) => s.missing.length).map((s) => `${s.name}: ${s.missing.join(", ")}`);
      warn("pipeline-not-ready", "Not ready to run yet", needs.length ? `Fill in ${needs.join(" · ")}` : view.warnings[0]);
      return { ok: true, text: `Not ready to run yet.\n${view.text}\n${needs.length ? "Ask the user for the missing fields in ONE short question (they can also type them into the card)." : "Tell the user what has to change, in one short line."}`, card: { pipelineId } };
    }
    const max = view.maxCredits !== null ? `up to ${credits(view.maxCredits)} credits` : "its price";
    return {
      ok: true,
      text:
        `The card now shows "Run · ${max}". NOTHING has started: only the user's click starts the pipeline and holds ${max}; unused credits are released at the end. ` +
        "Tell them in one short line that it is ready and they can press Run on the card. Do not say it started.",
      card: { pipelineId, runReady: true },
    };
  } catch (e) {
    return thrown("pipeline_run", e);
  }
}

/** pipeline_stop: cancels this chat's running pipeline. The current step stops and the unused hold is released. */
export async function pipelineStop(rawArgs: unknown): Promise<PipeResult> {
  const req = request("pipeline_stop");
  if (isFail(req)) return req;
  if (!req.pipelineId) return NO_PIPELINE;
  if (!PipelineStopArgs.safeParse(rawArgs).success) return fail("The pipeline_stop call was invalid. Call it with only a plan line.");
  const pipelineId = req.pipelineId;
  try {
    const latest = await req.convex.query(api.pipelineRuns.latestFor, { pipelineId: pid(pipelineId) });
    if (!latest || !ACTIVE_RUN.has(latest.status)) {
      return { ok: true, text: `Nothing to stop: ${latest ? `the last run already ${latest.status}` : "this pipeline has not run yet"}. Say so in one short line.`, card: { pipelineId } };
    }
    const r = await req.convex.mutation(api.pipelineRuns.cancel, { id: latest.id as Id<"pipeline_runs"> });
    return {
      ok: true,
      text: r.ok
        ? "Stopping the pipeline: the running step is cancelled and the credits held for steps that did not run are released. Steps that already finished were charged. Say this in one or two short lines."
        : "It had just finished, so there was nothing left to stop. Offer to read the results.",
      card: { pipelineId },
    };
  } catch (e) {
    return thrown("pipeline_stop", e);
  }
}

const SHORT = 600;
const FULL = 2500;
const TOTAL = 7000;

/** pipeline_results: the newest run of this chat's pipeline, per step: status, credits, time and (clipped) output. */
export async function pipelineResults(rawArgs: unknown): Promise<PipeResult> {
  const req = request("pipeline_results");
  if (isFail(req)) return req;
  if (!req.pipelineId) return NO_PIPELINE;
  const parsed = PipelineResultsArgs.safeParse(rawArgs);
  if (!parsed.success) return fail('The pipeline_results call was invalid. Use detail "short" or "full".');
  const pipelineId = req.pipelineId;
  try {
    const latest = await req.convex.query(api.pipelineRuns.latestFor, { pipelineId: pid(pipelineId) });
    if (!latest) return { ok: true, text: "This pipeline has not run yet, so there are no results. Say so and offer to show the Run button." };
    const d = await req.convex.query(api.pipelineRuns.detail, { id: latest.id as Id<"pipeline_runs"> });
    const each = parsed.data.detail === "full" ? FULL : SHORT;
    let budget = TOTAL;
    const lines = d.steps.map((s, i) => {
      const secs = s.durationMs !== null ? `, ${(s.durationMs / 1000).toFixed(1)}s` : "";
      const cost = s.chargedCredits !== null ? `, ${credits(s.chargedCredits)} credits` : "";
      let out = "";
      if (s.outputJson) {
        const room = Math.max(0, Math.min(each, budget));
        budget -= room;
        out = room ? `\n   Output${s.outputJson.length > room ? ` (first ${room} of ${s.outputJson.length} chars; the full output is in the run trace)` : ""}:\n${untrusted(s.outputJson.slice(0, room))}` : "";
      }
      return `${i + 1}. ${s.agentName}: ${s.status}${s.error ? `\n${untrusted(s.error)}` : ""}${cost}${secs}${out}`;
    });
    const total = d.durationMs !== null ? `, took ${(d.durationMs / 1000).toFixed(0)}s` : "";
    return {
      ok: true,
      text:
        `Pipeline run "${d.name}": ${d.status}${total}, ${credits(d.charged)} credits charged${d.heldCredits ? `, ${credits(d.heldCredits)} still held` : ""}.${d.error ? `\nError:\n${untrusted(d.error)}` : ""}\n${lines.join("\n")}\n\n` +
        (ACTIVE_RUN.has(d.status)
          ? "It is still running: report progress so far in one or two lines."
          : "Summarise what each step produced in plain words (2-5 short lines), not the raw JSON."),
      card: { pipelineId },
    };
  } catch (e) {
    return thrown("pipeline_results", e);
  }
}
