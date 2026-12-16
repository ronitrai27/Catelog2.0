import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../../convex/_generated/api";

const MAX_SIMILAR = 5;
const MIN_SHARED = 2;

type Listing = FunctionReturnType<typeof api.agents.listMarketplace>[number];
export type SimilarAgent = Pick<Listing, "slug" | "name" | "logoUrl" | "models" | "selfHosted" | "ratingAvg" | "ratingCount"> & {
  /** Tag ids in common with the agent being viewed. */
  shared: string[];
};

/** Up to five listed agents that share at least two tags with `agent`, best match first. */
export function similarAgents(agent: { slug: string; tags: string[] }, listed: Listing[]): SimilarAgent[] {
  const mine = new Set(agent.tags);
  return listed
    .filter((a) => a.slug !== agent.slug)
    .map(({ slug, name, logoUrl, models, selfHosted, ratingAvg, ratingCount, tags }) => ({
      slug, name, logoUrl, models, selfHosted, ratingAvg, ratingCount,
      shared: tags.filter((t) => mine.has(t)),
    }))
    .filter((a) => a.shared.length >= MIN_SHARED)
    .sort((a, b) => b.shared.length - a.shared.length || b.ratingAvg - a.ratingAvg || b.ratingCount - a.ratingCount)
    .slice(0, MAX_SIMILAR);
}
