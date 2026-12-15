import { ConvexError, v } from "convex/values";
import { internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { card, minMicrosOf } from "./pipeline";
import { latestPlan, unitPlanOf } from "./runs";
import { microsToCredits, runQuote } from "../src/lib/agent-display";
import { applyOpsCore, linkPlanCore, runPayloadCore, setInputsCore, setLinksCore, summaryCore, type AgentLite, type PipelineDb, type PipelineReader } from "./lib/pipelineOps";

/** Saved pipelines: the definition the builder edits. Runs copy it, so editing never changes a run. */

const MAX_STEPS = 10;
const MAX_STEP_JSON = 20_000;

async function me(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in." });
  return identity.subject;
}

const stepArg = v.object({ stepId: v.string(), slug: v.string(), mappingsJson: v.string(), manualJson: v.string() });

/** Create (no id) or overwrite (id) a saved pipeline. Returns its id. */
export const save = mutation({
  args: { id: v.optional(v.id("pipelines")), name: v.string(), steps: v.array(stepArg) },
  handler: async (ctx, { id, name, steps }) => {
    const userId = await me(ctx);
    if (steps.length > MAX_STEPS) throw new ConvexError({ code: "INVALID", message: `A pipeline has at most ${MAX_STEPS} steps.` });
    const rows = [];
    for (const s of steps) {
      if (s.mappingsJson.length + s.manualJson.length > MAX_STEP_JSON) throw new ConvexError({ code: "INVALID", message: "A step's inputs are too large to save." });
      const agent = await ctx.db.query("agents").withIndex("by_slug", (q) => q.eq("slug", s.slug)).first();
      if (!agent) throw new ConvexError({ code: "AGENT_NOT_FOUND", message: `Agent "${s.slug}" no longer exists.` });
      rows.push({ stepId: s.stepId.slice(0, 16), agentId: agent._id, agentSlug: agent.slug, mappingsJson: s.mappingsJson, manualJson: s.manualJson });
    }
    const doc = { name: name.trim().slice(0, 80) || "Untitled pipeline", steps: rows, updatedAt: Date.now() };
    if (id) {
      const row = await ctx.db.get(id);
      if (!row || row.userId !== userId) throw new ConvexError({ code: "NOT_FOUND", message: "Pipeline not found." });
      await ctx.db.patch(id, doc);
      return id;
    }
    return await ctx.db.insert("pipelines", { userId, createdAt: Date.now(), ...doc });
  },
});

/** The signed-in user's saved pipelines, most recently edited first. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const rows = await ctx.db.query("pipelines").withIndex("by_user_updated", (q) => q.eq("userId", identity.subject)).order("desc").take(50);
    return rows.map((p) => ({ id: p._id as string, name: p.name, stepCount: p.steps.length, updatedAt: p.updatedAt }));
  },
});

/** One saved pipeline, with each step's agent card (schemas and price) so the builder can rebuild it. */
export const get = query({
  args: { id: v.id("pipelines") },
  handler: async (ctx, { id }) => {
    const userId = await me(ctx);
    const p = await ctx.db.get(id);
    if (!p || p.userId !== userId) return null;
    const steps = [];
    for (const s of p.steps) {
      const agent = await ctx.db.get(s.agentId as Id<"agents">);
      steps.push({
        stepId: s.stepId,
        mappingsJson: s.mappingsJson,
        manualJson: s.manualJson,
        // A removed or paused agent still loads, so the user sees which step to replace
        available: !!agent && agent.status === "active" && !agent.selfHosted,
        agent: agent ? card(agent, await minMicrosOf(ctx, agent._id), await unitPlanOf(ctx, agent._id)) : null,
      });
    }
    return { id: p._id as string, name: p.name, steps };
  },
});

export const remove = mutation({
  args: { id: v.id("pipelines") },
  handler: async (ctx, { id }) => {
    const userId = await me(ctx);
    const p = await ctx.db.get(id);
    if (!p || p.userId !== userId) throw new ConvexError({ code: "NOT_FOUND", message: "Pipeline not found." });
    await ctx.db.delete(id);
  },
});

// ─── Chat-agent editing (applyOps / setInputs / summary) ────────────
// The logic lives in lib/pipelineOps.ts (unit tested without Convex); this part only connects it to the tables.

async function reader(ctx: QueryCtx): Promise<PipelineReader> {
  return {
    async getPipeline(id) {
      const nid = ctx.db.normalizeId("pipelines", id);
      const p = nid ? await ctx.db.get(nid) : null;
      return p ? { id: p._id as string, userId: p.userId, name: p.name, steps: p.steps.map((s) => ({ ...s, agentId: s.agentId as string })) } : null;
    },
    async agentsBySlug(slugs, opts) {
      const out = new Map<string, AgentLite>();
      for (const slug of slugs) {
        const a = await ctx.db.query("agents").withIndex("by_slug", (q) => q.eq("slug", slug)).first();
        if (!a) continue;
        let holdCredits: number | null | undefined;
        let unitPlan: AgentLite["unitPlan"];
        if (opts?.price) {
          const plan = await latestPlan(ctx, a._id);
          if (plan?.shape === "per_unit") unitPlan = plan;
          const micros = runQuote(plan).holdMicros;
          holdCredits = micros ? microsToCredits(micros) : null;
        }
        out.set(slug, { id: a._id as string, slug: a.slug, name: a.name, status: a.status, selfHosted: !!a.selfHosted, description: a.description, inputSchemaJson: a.inputSchemaJson, outputSchemaJson: a.outputSchemaJson, holdCredits, unitPlan });
      }
      return out;
    },
  };
}

async function writer(ctx: MutationCtx): Promise<PipelineDb> {
  const r = await reader(ctx);
  return {
    ...r,
    async insertPipeline(p) {
      const now = Date.now();
      return (await ctx.db.insert("pipelines", { userId: p.userId, name: p.name, steps: p.steps.map((s) => ({ ...s, agentId: s.agentId as Id<"agents"> })), createdAt: now, updatedAt: now })) as string;
    },
    async patchPipeline(id, p) {
      await ctx.db.patch(id as Id<"pipelines">, { name: p.name, steps: p.steps.map((s) => ({ ...s, agentId: s.agentId as Id<"agents"> })), updatedAt: Date.now() });
    },
  };
}

const opArg = v.union(
  v.object({ op: v.literal("add"), slug: v.string(), at: v.optional(v.number()), stepId: v.optional(v.string()) }),
  v.object({ op: v.literal("remove"), stepId: v.string() }),
  v.object({ op: v.literal("move"), stepId: v.string(), to: v.number() }),
  v.object({ op: v.literal("replace"), stepId: v.string(), slug: v.string() }),
  v.object({ op: v.literal("rename"), name: v.string() }),
);

/**
 * Edit a saved pipeline (or create one when `pipelineId` is omitted): add, remove, move, replace steps and rename.
 * All-or-nothing. Inputs are wired automatically from earlier steps. Returns the new state, or `{ ok: false, code, message }`.
 */
export const applyOps = mutation({
  args: { pipelineId: v.optional(v.id("pipelines")), ops: v.array(opArg) },
  handler: async (ctx, { pipelineId, ops }) => applyOpsCore(await writer(ctx), await me(ctx), { pipelineId, ops }),
});

/** Set or clear what the user wants in a step's inputs. Values are checked against the agent's schema. */
export const setInputs = mutation({
  args: { pipelineId: v.id("pipelines"), stepId: v.string(), values: v.record(v.string(), v.union(v.string(), v.number(), v.boolean())) },
  handler: async (ctx, args) => setInputsCore(await writer(ctx), await me(ctx), args),
});

/** What the rules could not connect, for the matching model (public agent facts only). */
export const linkPlan = query({
  args: { pipelineId: v.id("pipelines") },
  handler: async (ctx, { pipelineId }) => linkPlanCore(await reader(ctx), await me(ctx), pipelineId),
});

/** Saves the model's suggested links after checking each against the agents' schemas. */
export const setLinks = mutation({
  args: { pipelineId: v.id("pipelines"), links: v.array(v.object({ stepId: v.string(), input: v.string(), source: v.string() })) },
  handler: async (ctx, args) => setLinksCore(await writer(ctx), await me(ctx), args),
});

/** The pipeline as the chat agent reads it: per-step inputs, what is missing, the maximum cost, and a short text. */
export const summary = query({
  args: { pipelineId: v.id("pipelines") },
  handler: async (ctx, { pipelineId }) => summaryCore(await reader(ctx), await me(ctx), pipelineId),
});

/** MCP: a user's saved pipelines, most recently edited first (the MCP server passes the signed-in user's id). */
export const listForUser = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db.query("pipelines").withIndex("by_user_updated", (q) => q.eq("userId", userId)).order("desc").take(25);
    return rows.map((p) => ({ id: p._id as string, name: p.name, stepCount: p.steps.length, updatedAt: p.updatedAt }));
  },
});

/** MCP: one pipeline as the chat agent reads it (steps, inputs, what is missing, maximum cost). */
export const summaryForUser = internalQuery({
  args: { userId: v.string(), pipelineId: v.string() },
  handler: async (ctx, { userId, pipelineId }) => summaryCore(await reader(ctx), userId, pipelineId),
});

/** The run payload of a saved pipeline, typed on the server. Used by `temporal.startSaved` (the chat's Run button). */
export const runPayload = internalQuery({
  args: { pipelineId: v.string(), userId: v.string() },
  handler: async (ctx, { pipelineId, userId }) => runPayloadCore(await reader(ctx), userId, pipelineId),
});
