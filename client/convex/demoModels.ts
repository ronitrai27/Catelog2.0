import { internalMutation } from "./_generated/server";

/**
 * One-off: give some demo agents the newer open/other-lab models so the marketplace shows their logos.
 * Run once:  npx convex run demoModels:apply
 * Matches by slug, skips anything missing, never touches self-hosted agents.
 */
const DEMO_MODELS: Record<string, Array<{ id: string; provider: string }>> = {
  "lava-creation": [{ id: "deepseek-r1", provider: "deepseek" }],
  "competitor-teardown-pro": [{ id: "kimi-k2-thinking", provider: "moonshot" }],
  henry: [{ id: "grok-4", provider: "xai" }],
  "lead-email-agent": [{ id: "llama-4-maverick", provider: "meta" }],
  "gtm-agent": [
    { id: "llama-4-maverick", provider: "meta" },
    { id: "deepseek-v3", provider: "deepseek" },
  ],
};

export const apply = internalMutation({
  args: {},
  handler: async (ctx) => {
    const done: string[] = [];
    for (const [slug, models] of Object.entries(DEMO_MODELS)) {
      const agent = await ctx.db
        .query("agents")
        .filter((q) => q.eq(q.field("slug"), slug))
        .first();
      if (!agent || agent.selfHosted) continue;
      await ctx.db.patch(agent._id, { models });
      done.push(slug);
    }
    return done;
  },
});

/**
 * One-off: five demo research agents so the chef has real choices to search and compare.
 * Run once:  npx convex run demoModels:seedResearch
 * Idempotent (skips slugs that exist). They are listed only: their base URLs are placeholders, so a run will fail.
 * The chef's search index picks them up on its next sync (every 30 s).
 */
const RESEARCH_AGENTS = [
  {
    slug: "scholar-scout",
    name: "Scholar Scout",
    description: "Finds and reads academic papers on any topic, then writes a literature review with every claim linked to its source paper.",
    tags: ["research", "cited-sources", "summarization", "long-running"],
    capabilities: ["Searches papers and preprints", "Writes literature reviews", "Cites every claim"],
    models: [{ id: "deepseek-r1", provider: "deepseek" }],
    priceMicros: 700_000,
    rating: [4.4, 7],
  },
  {
    slug: "deep-dive-analyst",
    name: "Deep Dive Analyst",
    description: "Long-running deep research agent: breaks a question into sub-questions, researches each across dozens of web sources and returns a structured, cited report.",
    tags: ["deep-research", "deep-agent", "live-web-data", "cited-sources"],
    capabilities: ["Plans sub-questions", "Reads dozens of sources", "Writes structured cited reports"],
    models: [{ id: "kimi-k2-thinking", provider: "moonshot" }],
    priceMicros: 1_200_000,
    rating: [4.7, 12],
  },
  {
    slug: "market-pulse",
    name: "Market Pulse",
    description: "Sizes a market (TAM, SAM, SOM), maps key players and trends, and summarises demand signals for a product idea or industry.",
    tags: ["market-research", "live-web-data", "structured-output", "cited-sources"],
    capabilities: ["Estimates TAM, SAM and SOM", "Maps key players", "Spots market trends"],
    models: [{ id: "grok-4", provider: "xai" }],
    priceMicros: 900_000,
    rating: [4.3, 5],
  },
  {
    slug: "rival-radar",
    name: "Rival Radar",
    description: "Tracks your competitors' pricing, features and launches, and compares them side by side with your product.",
    tags: ["competitor-analysis", "market-research", "monitoring-alerts", "live-web-data"],
    capabilities: ["Compares pricing and features", "Tracks launches", "Finds positioning gaps"],
    models: [{ id: "llama-4-maverick", provider: "meta" }],
    priceMicros: 800_000,
    rating: [4.1, 4],
  },
  {
    slug: "truthlens",
    name: "TruthLens",
    description: "Fact-checks articles, reports and claims against primary sources and returns a verdict per claim with evidence links.",
    tags: ["fact-checking", "research", "verified-results", "cited-sources"],
    capabilities: ["Checks each claim", "Finds primary sources", "Gives a verdict with evidence"],
    models: [{ id: "deepseek-v3", provider: "deepseek" }],
    priceMicros: 500_000,
    rating: [4.5, 9],
  },
];

const TOPIC_SCHEMA = JSON.stringify({
  type: "object",
  properties: { topic: { type: "string", description: "What to research" } },
  required: ["topic"],
});
const REPORT_SCHEMA = JSON.stringify({
  type: "object",
  properties: { report: { type: "string" }, sources: { type: "array", items: { type: "string" } } },
  required: ["report"],
});

export const seedResearch = internalMutation({
  args: {},
  handler: async (ctx) => {
    // owned by whoever owns the existing demo agents
    const owner = await ctx.db
      .query("agents")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .first();
    if (!owner) throw new Error("No existing agent to copy the owner from");
    const now = Date.now();
    const added: string[] = [];
    for (const a of RESEARCH_AGENTS) {
      const exists = await ctx.db
        .query("agents")
        .withIndex("by_slug", (q) => q.eq("slug", a.slug))
        .first();
      if (exists) continue;
      const agentId = await ctx.db.insert("agents", {
        ownerId: owner.ownerId,
        slug: a.slug,
        name: a.name,
        nameKey: a.name.toLowerCase().replace(/\s+/g, " ").trim(),
        description: a.description,
        baseUrl: `https://demo.catelog.invalid/${a.slug}`,
        version: "1.0.0",
        status: "active",
        tags: a.tags,
        keyCapabilities: a.capabilities,
        models: a.models,
        inputSchemaJson: TOPIC_SCHEMA,
        outputSchemaJson: REPORT_SCHEMA,
        verification: { verifiedAt: now, latencyMs: 120 },
        contractAcceptedAt: now,
        ratingAvg: a.rating[0],
        ratingCount: a.rating[1],
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("agent_pricing", { agentId, plan: { shape: "per_run", priceMicros: a.priceMicros }, createdAt: now });
      for (const tagId of a.tags) await ctx.db.insert("agent_tags", { agentId, tagId });
      added.push(a.slug);
    }
    return added;
  },
});
