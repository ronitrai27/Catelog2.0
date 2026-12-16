import { cache } from "react";
import { fetchQuery } from "convex/nextjs";
import { api } from "../../../../convex/_generated/api";
import { cached } from "@/lib/redis/cache";
import { getRedis } from "@/lib/redis/client";

/**
 * The public catalog, cached in Redis: the marketplace lists and each agent's and skill's page. Visitors read these instead of
 * Convex. An entry lives for an hour, and is dropped early when a listing or review changes (see app/actions/catalog-cache).
 */
const CACHE_SECONDS = 60 * 60;
// Unknown slugs are cached briefly, so repeated bad URLs don't hit Convex either
const MISS_SECONDS = 60;

// Development and production may share one Redis; each Convex deployment keeps its own entries
const deployment = () => process.env.NEXT_PUBLIC_CONVEX_URL?.replace(/^https?:\/\//, "").split(".")[0] ?? "default";

export const marketplaceKey = () => `marketplace:v1:${deployment()}`;
export const agentPageKey = (slug: string) => `agent-page:v3:${deployment()}:${slug}`;

export const skillPageKey = (slug: string) => `skill-page:v1:${deployment()}:${slug}`;

/** Every listed agent and skill, as the marketplace table shows them. `cache` shares one read per request. */
export const loadMarketplace = cache(() =>
  cached(marketplaceKey(), CACHE_SECONDS, async () => {
    const [agents, skills] = await Promise.all([
      fetchQuery(api.agents.listMarketplace, {}),
      fetchQuery(api.skills.listMarketplace, {}),
    ]);
    return { agents, skills };
  }),
);

/** A cached page by slug; a missing one is cached too, briefly. */
async function loadPage<T>(key: string, load: () => Promise<T | null>): Promise<T | null> {
  // wrapped, so "not found" is a cacheable value and not null
  const entry = await cached(key, CACHE_SECONDS, async () => ({ page: await load() }));
  if (!entry.page) await getRedis()?.expire(key, MISS_SECONDS).catch(() => undefined);
  return entry.page;
}

/** One agent's page (self-hosted listings too); null when there is no such agent. Its run charts are read live. */
export const loadAgentPage = cache((slug: string) =>
  loadPage(agentPageKey(slug), () => fetchQuery(api.agentPage.getBySlug, { slug })),
);

/** One skill's page; null when there is no such skill. */
export const loadSkillPage = cache((slug: string) =>
  loadPage(skillPageKey(slug), () => fetchQuery(api.skills.getBySlug, { slug })),
);
