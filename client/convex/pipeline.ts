import { v } from "convex/values";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { acceptedTypes, feedsTypes, flattenSchema, type SemType } from "./lib/pipelineIO";

/** Agents read per bucket when ranking next steps. Bounded so the cost does not grow with the catalog. */
const BUCKET = 40;
export const PAGE = 8;

const qualityRank = (a: Doc<"agents">) => Math.round(((a.ratingAvg ?? 0) * Math.log2(2 + (a.ratingCount ?? 0))) * 100);

/** Rebuilds one agent's index rows. Call after register / re-register. Self-hosted and non-active agents are dropped. */
export async function reindexAgent(ctx: MutationCtx, agentId: Id<"agents">) {
  const old = await ctx.db.query("agent_io").withIndex("by_agent", (q) => q.eq("agentId", agentId)).collect();
  for (const row of old) await ctx.db.delete(row._id);
  const oldAccepts = await ctx.db.query("agent_accepts").withIndex("by_agent", (q) => q.eq("agentId", agentId)).collect();
  for (const row of oldAccepts) await ctx.db.delete(row._id);

  const agent = await ctx.db.get(agentId);
  if (!agent || agent.selfHosted || agent.status !== "active") return;

  const inputs = flattenSchema(agent.inputSchemaJson, "in");
  const outputs = flattenSchema(agent.outputSchemaJson, "out");
  if (inputs.length === 0) return;
  const accepts = acceptedTypes(inputs);
  const provides = [...new Set(outputs.map((f) => f.sem))];
  const rank = qualityRank(agent);

  await ctx.db.insert("agent_io", {
    agentId,
    searchText: `${agent.name} ${agent.tags.join(" ")} ${agent.description}`.toLowerCase().slice(0, 2000),
    accepts,
    provides,
    rank,
    schemaVersion: agent.version,
  });
  // An agent with no required input (all defaults) can follow anything: file it under "text"
  for (const semType of accepts.length ? accepts : ["text"]) {
    await ctx.db.insert("agent_accepts", { semType, rank, agentId });
  }
}

/** One-off backfill: `npx convex run pipeline:backfill`. Re-run with the returned cursor until `done`. */
export const backfill = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("agents").paginate({ numItems: 25, cursor: cursor ?? null });
    for (const a of page.page) await reindexAgent(ctx, a._id);
    return { done: page.isDone, cursor: page.continueCursor, indexed: page.page.length };
  },
});

/** Cheapest price of an agent's latest plan, in micros, or null when it has none. */
export async function minMicrosOf(ctx: QueryCtx, agentId: Id<"agents">): Promise<number | null> {
  const price = await ctx.db.query("agent_pricing").withIndex("by_agent_created", (x) => x.eq("agentId", agentId)).order("desc").first();
  const plan = price?.plan as { shape?: string; priceMicros?: number; pricePerUnitMicros?: number; tiers?: Array<{ priceMicros: number }> } | undefined;
  const micros = !plan ? null : plan.shape === "per_run" ? plan.priceMicros : plan.shape === "per_unit" ? plan.pricePerUnitMicros : plan.tiers ? Math.min(...plan.tiers.map((t) => t.priceMicros)) : null;
  return (micros as number | null | undefined) ?? null;
}

export function card(a: Doc<"agents">, minMicros: number | null) {
  return {
    id: a._id as string,
    slug: a.slug,
    name: a.name,
    description: a.description.slice(0, 160),
    logoUrl: a.logoUrl ?? null,
    tags: a.tags.slice(0, 3),
    ratingAvg: a.ratingAvg ?? 0,
    inputSchemaJson: a.inputSchemaJson,
    outputSchemaJson: a.outputSchemaJson,
    minMicros,
  };
}

/**
 * Next-step candidates. Two modes, both bounded:
 *  - `q` given: full-text search over indexed (hosted) agents, at most `limit` rows.
 *  - otherwise: read the inverted-index buckets for every meaning the upstream outputs can supply (`provides`), best
 *    rank first, at most BUCKET per bucket, then merge. The caller scores each card with `compat()`.
 * Never returns self-hosted agents and re-checks status at read time. Skills live in another table and never appear.
 */
export const candidates = query({
  args: {
    q: v.optional(v.string()),
    /** Semantic types the pipeline can currently supply (union of earlier outputs). */
    provides: v.array(v.string()),
    exclude: v.optional(v.array(v.string())),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { q, provides, exclude, limit }) => {
    const max = Math.min(limit ?? 24, 48);
    const skip = new Set(exclude ?? []);
    let ids: Id<"agents">[] = [];

    if (q && q.trim().length >= 2) {
      const rows = await ctx.db
        .query("agent_io")
        .withSearchIndex("search_text", (s) => s.search("searchText", q.trim().toLowerCase()))
        .take(max * 2);
      ids = rows.map((r) => r.agentId);
    } else {
      const wanted = new Set<string>();
      for (const p of provides) for (const t of feedsTypes(p as SemType)) wanted.add(t);
      wanted.add("text");
      const seen = new Map<string, number>();
      for (const semType of wanted) {
        const rows = await ctx.db
          .query("agent_accepts")
          .withIndex("by_type_rank", (x) => x.eq("semType", semType))
          .order("desc")
          .take(BUCKET);
        for (const r of rows) seen.set(r.agentId, Math.max(seen.get(r.agentId) ?? 0, r.rank));
      }
      ids = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id as Id<"agents">);
    }

    const out = [];
    for (const id of ids) {
      if (out.length >= max) break;
      if (skip.has(id)) continue;
      const a = await ctx.db.get(id);
      if (!a || a.selfHosted || a.status !== "active") continue;
      const price = await ctx.db.query("agent_pricing").withIndex("by_agent_created", (x) => x.eq("agentId", id)).order("desc").first();
      const plan = price?.plan as { shape?: string; priceMicros?: number; pricePerUnitMicros?: number; tiers?: Array<{ priceMicros: number }> } | undefined;
      const micros = !plan ? null : plan.shape === "per_run" ? plan.priceMicros : plan.shape === "per_unit" ? plan.pricePerUnitMicros : plan.tiers ? Math.min(...plan.tiers.map((t) => t.priceMicros)) : null;
      out.push(card(a, (micros as number | null | undefined) ?? null));
    }
    return out;
  },
});

/** Start-of-pipeline picker: top hosted agents (or a text search), nothing else. */
export const starters = query({
  args: { q: v.optional(v.string()), limit: v.optional(v.number()) },
  handler: async (ctx, { q, limit }): Promise<ReturnType<typeof card>[]> => {
    const max = Math.min(limit ?? 12, 24);
    let ids: Id<"agents">[];
    if (q && q.trim().length >= 2) {
      ids = (await ctx.db.query("agent_io").withSearchIndex("search_text", (s) => s.search("searchText", q.trim().toLowerCase())).take(max * 2)).map((r) => r.agentId);
    } else {
      ids = (await ctx.db.query("agent_accepts").withIndex("by_type_rank", (x) => x.eq("semType", "text")).order("desc").take(max * 2)).map((r) => r.agentId);
      const urlFirst = await ctx.db.query("agent_accepts").withIndex("by_type_rank", (x) => x.eq("semType", "url")).order("desc").take(max);
      ids = [...new Set([...ids, ...urlFirst.map((r) => r.agentId)])];
    }
    const out = [];
    for (const id of ids) {
      if (out.length >= max) break;
      const a = await ctx.db.get(id);
      if (!a || a.selfHosted || a.status !== "active") continue;
      out.push(card(a, null));
    }
    return out;
  },
});
