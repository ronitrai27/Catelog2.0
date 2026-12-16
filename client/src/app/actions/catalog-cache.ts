"use server";

import { isAuthenticated } from "@/lib/auth-server";
import { agentPageKey, marketplaceKey, skillPageKey } from "@/modules/space/catalog/catalog-cache";
import { getRedis } from "@/lib/redis/client";

/**
 * Drops the cached marketplace and the pages of the given agents or skills, so the next visit rebuilds them from Convex.
 * Called by the browser right after a listing or review is saved. It only deletes cache entries.
 */
export async function refreshCatalog(slugs: string[] = []): Promise<void> {
  if (!Array.isArray(slugs)) return;
  const valid = slugs.filter((s) => typeof s === "string" && /^[a-z0-9-]{1,100}$/i.test(s)).slice(0, 5);
  try {
    if (!(await isAuthenticated())) return;
    await getRedis()?.del(marketplaceKey(), ...valid.flatMap((s) => [agentPageKey(s), skillPageKey(s)]));
  } catch {
    // the cache expires on its own within the hour
  }
}
