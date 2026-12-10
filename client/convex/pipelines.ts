import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { card, minMicrosOf } from "./pipeline";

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
        agent: agent ? card(agent, await minMicrosOf(ctx, agent._id)) : null,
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
