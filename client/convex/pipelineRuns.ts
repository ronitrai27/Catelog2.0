import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { escrowCredits, getCredits } from "./escrow";
import { announcePipelineEnd } from "./chatRuns";
import { callerOf, checkAgentLimits, latestPlan, timeoutFor } from "./runs";
import { flattenSchema, missingInputs, resolveInput, type Mapping } from "./lib/pipelineIO";
import { stepPrice } from "./lib/pipelinePrice";
import { requestedUnits, unitsProblem } from "../src/lib/agent-display";

/**
 * Pipelines run on the server. `admit` holds the whole chain once and stores a frozen copy of the steps; the
 * worker's `runPipelineWorkflow` then calls `openStep` (input from earlier outputs, the step's share of the hold
 * moves onto a normal run), runs that run as a child workflow, and calls `closeStep`. `finish` releases whatever
 * is still held. Each step is billed by the normal run `complete()`, right after its output arrives.
 */

const MAX_STEPS = 10;
const EVENTS_SHOWN = 200;
const MAX_INPUT_CHARS = 256_000;
/** How long a step may wait for a busy agent, plus room for the worker. Used only for the safety deadline. */
const STEP_SLACK_S = 20 * 60;
const TERMINAL = new Set(["succeeded", "failed", "cancelled"]);

async function me(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in." });
  return identity.subject;
}

async function owned(ctx: QueryCtx, id: Id<"pipeline_runs">) {
  const userId = await me(ctx);
  const row = await ctx.db.get(id);
  if (!row || row.userId !== userId) throw new ConvexError({ code: "NOT_FOUND", message: "Pipeline run not found." });
  return row;
}

const parse = <T>(json: string | undefined, fallback: T): T => {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
};

const stepArg = v.object({ stepId: v.string(), slug: v.string(), mappingsJson: v.string(), manualJson: v.string() });
type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });

// ─── Admission ──────────────────────────────────────────────────────

/**
 * Validates every step, prices it at its maximum, checks the wallet once and holds the total on the pipeline row.
 * Same idempotency key = same pipeline run, so a double click or a retried request never holds twice.
 */
export const admit = internalMutation({
  args: {
    userId: v.string(),
    name: v.string(),
    pipelineId: v.optional(v.id("pipelines")),
    /** Chat to post the end-of-run note into. Must be this user's chat (or not exist yet). */
    chatId: v.optional(v.string()),
    idempotencyKey: v.string(),
    steps: v.array(stepArg),
  },
  handler: async (ctx, args): Promise<{ ok: true; id: Id<"pipeline_runs">; stepCount: number; timeoutSeconds: number; existing: boolean } | Fail> => {
    const key = args.idempotencyKey.slice(0, 64);
    const prior = await ctx.db
      .query("pipeline_runs")
      .withIndex("by_user_idem", (q) => q.eq("userId", args.userId).eq("idempotencyKey", key))
      .first();
    if (prior) {
      const timeoutSeconds = Math.max(60, Math.round(((prior.deadlineAt ?? Date.now()) - prior.createdAt) / 1000));
      return { ok: true, id: prior._id, stepCount: prior.steps.length, timeoutSeconds, existing: true };
    }

    if (args.chatId) {
      const chat = await ctx.db.query("chats").withIndex("by_chatId", (q) => q.eq("chatId", args.chatId!)).first();
      if (chat && chat.userId !== args.userId) return fail("NOT_FOUND", "Chat not found.");
    }
    if (args.steps.length === 0 || args.steps.length > MAX_STEPS) return fail("INVALID", `A pipeline needs 1 to ${MAX_STEPS} steps.`);
    if (new Set(args.steps.map((s) => s.stepId)).size !== args.steps.length) return fail("INVALID", "Step ids must be unique.");

    const seen = new Set<string>();
    const steps: Doc<"pipeline_runs">["steps"] = [];
    let total = 0;
    let budgetS = 0;
    for (const [i, s] of args.steps.entries()) {
      const label = `Step ${i + 1}`;
      const agent = await ctx.db.query("agents").withIndex("by_slug", (q) => q.eq("slug", s.slug)).first();
      if (!agent || agent.selfHosted) return fail("AGENT_NOT_FOUND", `${label}: this agent can't run on Catelog.`);
      if (agent.status !== "active") return fail("AGENT_PAUSED", `${label} (${agent.name}) is not accepting runs right now.`);

      const mappings = parse<Mapping[]>(s.mappingsJson, []);
      const manual = parse<Record<string, unknown>>(s.manualJson, {});
      if (!Array.isArray(mappings) || typeof manual !== "object" || manual === null) return fail("INVALID", `${label}: invalid inputs.`);
      // A step may only read outputs of steps before it
      for (const m of mappings) {
        if (m.source && !seen.has(m.source.split(".")[0])) return fail("INVALID", `${label} (${agent.name}) reads from a step that doesn't run before it.`);
      }
      const missing = missingInputs(flattenSchema(agent.inputSchemaJson, "in"), mappings, manual);
      if (missing.length) return fail("MISSING_INPUT", `${label} (${agent.name}): fill in ${missing.join(", ")}.`);

      const { credits: holdCredits, problem } = stepPrice(await latestPlan(ctx, agent._id), mappings, manual, agent.inputSchemaJson);
      if (problem) return fail("INVALID_INPUT", `${label} (${agent.name}): ${problem}`);
      if (!holdCredits) return fail("NO_PRICE", `${label} (${agent.name}) has no price set.`);
      const timeoutSeconds = timeoutFor(agent);
      total += holdCredits;
      budgetS += timeoutSeconds + STEP_SLACK_S;
      seen.add(s.stepId);
      steps.push({
        stepId: s.stepId.slice(0, 16),
        agentSlug: agent.slug,
        agentName: agent.name,
        logoUrl: agent.logoUrl ?? undefined,
        status: "pending",
        mappingsJson: JSON.stringify(mappings),
        manualJson: JSON.stringify(manual),
        holdCredits,
        timeoutSeconds,
      });
    }
    total = Math.round(total * 100) / 100;

    const available = (await getCredits(ctx, args.userId)) - (await escrowCredits(ctx, args.userId));
    if (available < total) {
      return fail(
        "INSUFFICIENT_FUNDS",
        `Not enough credits: this pipeline can cost up to ${total} and ${Math.max(0, Math.round(available * 100) / 100)} are available.`,
      );
    }

    const now = Date.now();
    const id = await ctx.db.insert("pipeline_runs", {
      userId: args.userId,
      name: args.name.trim().slice(0, 80) || "Untitled pipeline",
      pipelineId: args.pipelineId,
      chatId: args.chatId?.slice(0, 64),
      status: "queued",
      steps,
      holdCredits: total,
      holdStatus: "held",
      idempotencyKey: key,
      deadlineAt: now + budgetS * 1000,
      createdAt: now,
    });
    await ctx.db.patch(id, { workflowId: `pipe-${id}` });
    return { ok: true, id, stepCount: steps.length, timeoutSeconds: budgetS, existing: false };
  },
});

// ─── Worker steps ───────────────────────────────────────────────────

type OpenResult =
  | { kind: "started"; runId: string; timeoutSeconds: number }
  | { kind: "busy"; retryAfterSec: number }
  | { kind: "failed"; code: string; message: string };

async function outputsBefore(ctx: MutationCtx, p: Doc<"pipeline_runs">, index: number) {
  const outputs: Record<string, unknown> = {};
  for (const s of p.steps.slice(0, index)) {
    if (!s.runId) continue;
    const row = await ctx.db.query("run_outputs").withIndex("by_run", (q) => q.eq("runId", s.runId!)).first();
    outputs[s.stepId] = parse<unknown>(row?.outputJson, {});
  }
  return outputs;
}

/**
 * Starts step `index`: builds its input from earlier outputs, moves its share of the hold onto a new run and
 * queues that run. Idempotent: a step that already has a run returns it (the worker retries this call).
 */
export const openStep = internalMutation({
  args: { id: v.id("pipeline_runs"), index: v.number() },
  handler: async (ctx, { id, index }): Promise<OpenResult> => {
    const p = await ctx.db.get(id);
    if (!p) return { kind: "failed", code: "NOT_FOUND", message: "Pipeline run not found." };
    const step = p.steps[index];
    if (!step) return { kind: "failed", code: "NOT_FOUND", message: "Step not found." };
    if (step.runId) {
      const run = await ctx.db.get(step.runId);
      return { kind: "started", runId: step.runId, timeoutSeconds: run?.timeoutSeconds ?? step.timeoutSeconds ?? 600 };
    }
    if (TERMINAL.has(p.status)) return { kind: "failed", code: "PIPELINE_CLOSED", message: "The pipeline was already closed." };

    const label = `${step.agentName} (step ${index + 1})`;
    const agent = await ctx.db.query("agents").withIndex("by_slug", (q) => q.eq("slug", step.agentSlug)).first();
    if (!agent || agent.status !== "active") return { kind: "failed", code: "AGENT_PAUSED", message: `${label} is not accepting runs right now.` };

    const mappings = parse<Mapping[]>(step.mappingsJson, []);
    const input = resolveInput(mappings, await outputsBefore(ctx, p, index), parse<Record<string, unknown>>(step.manualJson, {}));
    // Required fields that a mapping should have filled but the earlier output didn't have
    const missing = missingInputs(flattenSchema(agent.inputSchemaJson, "in"), [], input);
    if (missing.length) {
      return { kind: "failed", code: "MAPPING_FAILED", message: `${label} needs ${missing.join(", ")}, which the earlier output didn't provide.` };
    }
    const inputJson = JSON.stringify(input);
    if (inputJson.length > MAX_INPUT_CHARS) return { kind: "failed", code: "INPUT_TOO_LARGE", message: `${label}: the input from the earlier step is too large.` };

    const plan = await latestPlan(ctx, agent._id);
    const problem = unitsProblem(plan, requestedUnits(plan, input, agent.inputSchemaJson));
    if (problem) return { kind: "failed", code: "INVALID_INPUT", message: `${label}: ${problem}` };

    const timeoutSeconds = timeoutFor(agent);
    const limited = await checkAgentLimits(ctx, agent, timeoutSeconds);
    if (limited) return { kind: "busy", retryAfterSec: limited.retryAfterSec ?? 5 };

    // Move this step's share of the chain hold onto its run: total escrow stays the same
    const holdCredits = step.holdCredits ?? 0;
    const now = Date.now();
    const runId = await ctx.db.insert("runs", {
      agentId: agent._id,
      userId: p.userId,
      source: "session",
      status: "queued",
      inputJson,
      holdCredits,
      holdStatus: "held",
      timeoutSeconds,
      createdAt: now,
      pipelineRunId: id,
      ...(await callerOf(ctx, p.userId)),
    });
    await ctx.db.patch(id, {
      holdCredits: Math.max(0, Math.round(((p.holdCredits ?? 0) - holdCredits) * 100) / 100),
      steps: p.steps.map((s, i) => (i === index ? { ...s, runId, status: "running" } : s)),
      ...(p.status === "queued" ? { status: "running" as const, startedAt: now } : {}),
    });
    return { kind: "started", runId, timeoutSeconds };
  },
});

/** After the step's child workflow ended: did its run succeed? Records the step's final state. */
export const closeStep = internalMutation({
  args: { id: v.id("pipeline_runs"), index: v.number() },
  handler: async (ctx, { id, index }): Promise<{ ok: true } | { ok: false; code: string; message: string }> => {
    const p = await ctx.db.get(id);
    const step = p?.steps[index];
    if (!p || !step) return { ok: false, code: "NOT_FOUND", message: "Step not found." };
    const run = step.runId ? await ctx.db.get(step.runId) : null;
    if (!run) return { ok: false, code: "STEP_LOST", message: `${step.agentName} never started.` };
    const ok = run.status === "succeeded";
    if (!ok && !TERMINAL.has(run.status)) return { ok: false, code: "STEP_UNFINISHED", message: `${step.agentName} did not finish.` };
    const error = ok ? undefined : (run.error?.message ?? `${step.agentName} failed.`);
    await ctx.db.patch(id, { steps: p.steps.map((s, i) => (i === index ? { ...s, status: ok ? "succeeded" : "failed", error } : s)) });
    return ok ? { ok: true } : { ok: false, code: run.error?.code ?? "STEP_FAILED", message: error! };
  },
});

async function close(ctx: MutationCtx, p: Doc<"pipeline_runs">, status: "succeeded" | "failed" | "cancelled", error?: { code: string; message: string }) {
  if (TERMINAL.has(p.status)) return false;
  const steps = [];
  let charged = 0;
  for (const s of p.steps) {
    if (!s.runId) steps.push(s.status === "pending" ? { ...s, status: "skipped" } : s);
    else {
      const run = await ctx.db.get(s.runId);
      charged += run?.chargedCredits ?? 0;
      const live = !run || !TERMINAL.has(run.status) ? s.status : run.status === "succeeded" ? "succeeded" : "failed";
      steps.push({ ...s, status: live });
    }
  }
  await ctx.db.patch(p._id, {
    status,
    steps,
    finishedAt: Date.now(),
    // Steps that never started give their share back
    ...(p.holdStatus === "held" ? { holdStatus: "released" as const } : {}),
    ...(error ? { error: { code: error.code.slice(0, 64), message: error.message.slice(0, 500) } } : {}),
  });
  await announcePipelineEnd(ctx, { ...p, steps }, status, { charged: Math.round(charged * 100) / 100, error: error?.message });
  return true;
}

/** Last call of the workflow (and of the start action when Temporal can't be reached). Releases the rest of the hold. */
export const finish = internalMutation({
  args: {
    id: v.id("pipeline_runs"),
    status: v.union(v.literal("succeeded"), v.literal("failed"), v.literal("cancelled")),
    error: v.optional(v.object({ code: v.string(), message: v.string() })),
  },
  handler: async (ctx, { id, status, error }) => {
    const p = await ctx.db.get(id);
    if (!p) return { ok: false as const };
    return { ok: await close(ctx, p, status, error) };
  },
});

/** Safety net (cron): a pipeline past its deadline is closed and its hold released, even if its workflow was lost. */
export const reapStale = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let reaped = 0;
    for (const status of ["queued", "running"] as const) {
      const rows = await ctx.db
        .query("pipeline_runs")
        .withIndex("by_status_deadline", (q) => q.eq("status", status).lt("deadlineAt", now))
        .take(100);
      for (const p of rows) {
        if (await close(ctx, p, "failed", { code: "TIMEOUT", message: "The pipeline ran past its time limit and was stopped." })) reaped++;
      }
    }
    return { reaped };
  },
});

// ─── Buyer ──────────────────────────────────────────────────────────

/** Stops a running pipeline. The workflow cancels the current step and then releases the rest of the hold. */
export const cancel = mutation({
  args: { id: v.id("pipeline_runs") },
  handler: async (ctx, { id }) => {
    const p = await owned(ctx, id);
    if (TERMINAL.has(p.status)) return { ok: false as const };
    await ctx.scheduler.runAfter(0, internal.temporal.cancelPipeline, { id });
    return { ok: true as const };
  },
});

/** Newest run of a saved pipeline, so the builder can re-attach after a refresh. */
export const latestFor = query({
  args: { pipelineId: v.id("pipelines") },
  handler: async (ctx, { pipelineId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const p = await ctx.db.query("pipeline_runs").withIndex("by_pipeline_created", (q) => q.eq("pipelineId", pipelineId)).order("desc").first();
    if (!p || p.userId !== identity.subject) return null;
    return { id: p._id as string, status: p.status };
  },
});

const ACTIVE = new Set(["awaiting_input", "queued", "running"]);

function stepStatus(s: Doc<"pipeline_runs">["steps"][number], run: Doc<"runs"> | null): string {
  if (!run) return s.status;
  if (ACTIVE.has(run.status)) return "running";
  return run.status === "succeeded" ? "succeeded" : "failed";
}

const runDuration = (r: Doc<"runs">) => r.durationMs ?? (r.finishedAt ? r.finishedAt - (r.startedAt ?? r.createdAt) : null);

/** Past pipeline runs, newest first, with totals read from the step runs. */
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const userId = await me(ctx);
    const res = await ctx.db.query("pipeline_runs").withIndex("by_user_created", (q) => q.eq("userId", userId)).order("desc").paginate(paginationOpts);
    const page = [];
    for (const p of res.page) {
      let charged = 0;
      // Server-run pipelines (they have a deadline) are live until closed; old browser-run rows only while a step runs
      let active = !!p.deadlineAt && (p.status === "queued" || p.status === "running");
      for (const s of p.steps) {
        const run = s.runId ? await ctx.db.get(s.runId) : null;
        charged += run?.chargedCredits ?? 0;
        if (run && ACTIVE.has(run.status)) active = true;
      }
      page.push({
        id: p._id as string,
        name: p.name,
        status: p.status,
        stepCount: p.steps.length,
        done: p.steps.filter((s) => s.status === "succeeded").length,
        agents: p.steps.map((s) => ({ name: s.agentName, logoUrl: s.logoUrl ?? null })).slice(0, 4),
        charged,
        active,
        createdAt: p.createdAt,
        durationMs: p.finishedAt ? p.finishedAt - p.createdAt : null,
      });
    }
    return { ...res, page };
  },
});

/** One pipeline run with every step's live status, charge, duration, trace events and output. Reactive. */
export const detail = query({
  args: { id: v.id("pipeline_runs") },
  handler: async (ctx, { id }) => {
    const p = await owned(ctx, id);
    let charged = 0;
    const steps = [];
    for (const s of p.steps) {
      const run = s.runId ? await ctx.db.get(s.runId) : null;
      const output = run ? await ctx.db.query("run_outputs").withIndex("by_run", (q) => q.eq("runId", run._id)).first() : null;
      const events = run
        ? (await ctx.db.query("run_events").withIndex("by_run_seq", (q) => q.eq("runId", run._id)).order("desc").take(EVENTS_SHOWN)).reverse()
        : [];
      charged += run?.chargedCredits ?? 0;
      steps.push({
        stepId: s.stepId,
        agentName: s.agentName,
        agentSlug: s.agentSlug,
        logoUrl: s.logoUrl ?? null,
        status: stepStatus(s, run),
        error: run?.error?.message ?? s.error ?? null,
        runId: s.runId ? (s.runId as string) : null,
        chargedCredits: run?.chargedCredits ?? null,
        holdCredits: run?.holdCredits ?? null,
        durationMs: run ? runDuration(run) : null,
        startedAt: run?.startedAt ?? null,
        outputJson: output?.outputJson ?? null,
        events: events.map((e) => ({ seq: e.seq, type: e.type, dataJson: e.dataJson, at: e.at })),
      });
    }
    return {
      id: p._id as string,
      name: p.name,
      status: p.status,
      createdAt: p.createdAt,
      finishedAt: p.finishedAt ?? null,
      durationMs: p.finishedAt ? p.finishedAt - p.createdAt : null,
      charged,
      /** Still held for steps that haven't started. */
      heldCredits: p.holdStatus === "held" ? (p.holdCredits ?? 0) : 0,
      error: p.error?.message ?? null,
      pipelineId: p.pipelineId ? (p.pipelineId as string) : null,
      steps,
    };
  },
});
