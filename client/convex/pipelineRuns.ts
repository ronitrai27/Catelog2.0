import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

const MAX_STEPS = 20;
const EVENTS_SHOWN = 200;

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

export const start = mutation({
  args: {
    name: v.string(),
    steps: v.array(v.object({ stepId: v.string(), agentSlug: v.string(), agentName: v.string(), logoUrl: v.optional(v.string()) })),
  },
  handler: async (ctx, { name, steps }) => {
    const userId = await me(ctx);
    if (steps.length === 0 || steps.length > MAX_STEPS) throw new ConvexError({ code: "INVALID", message: `A pipeline needs 1 to ${MAX_STEPS} steps.` });
    return await ctx.db.insert("pipeline_runs", {
      userId,
      name: name.trim().slice(0, 80) || "Untitled pipeline",
      status: "running",
      steps: steps.map((s) => ({ ...s, status: "pending" })),
      createdAt: Date.now(),
    });
  },
});

export const setStep = mutation({
  args: {
    id: v.id("pipeline_runs"),
    stepId: v.string(),
    status: v.optional(v.string()),
    runId: v.optional(v.id("runs")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { id, stepId, status, runId, error }) => {
    const row = await owned(ctx, id);
    if (runId) {
      const run = await ctx.db.get(runId);
      if (!run || run.userId !== row.userId) throw new ConvexError({ code: "NOT_FOUND", message: "Run not found." });
    }
    await ctx.db.patch(id, {
      steps: row.steps.map((s) =>
        s.stepId === stepId
          ? { ...s, ...(status ? { status } : {}), ...(runId ? { runId } : {}), ...(error !== undefined ? { error: error.slice(0, 500) } : {}) }
          : s,
      ),
    });
  },
});

export const finish = mutation({
  args: { id: v.id("pipeline_runs"), status: v.union(v.literal("succeeded"), v.literal("failed")) },
  handler: async (ctx, { id, status }) => {
    const row = await owned(ctx, id);
    if (row.status !== "running") return;
    await ctx.db.patch(id, { status, finishedAt: Date.now() });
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
      let active = false;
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
      steps,
    };
  },
});
