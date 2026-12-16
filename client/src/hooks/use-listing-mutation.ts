"use client";

import { useCallback } from "react";
import { useMutation } from "convex/react";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { refreshCatalog } from "@/app/actions/catalog-cache";

/**
 * `useMutation` for anything that changes a public listing: after it succeeds, the cached marketplace (and the page of
 * the agent whose `slug` is passed) is dropped, so the change shows up at once instead of within the hour.
 */
export function useListingMutation<M extends FunctionReference<"mutation">>(mutation: M) {
  const run = useMutation(mutation) as unknown as (args: FunctionArgs<M>) => Promise<FunctionReturnType<M>>;
  return useCallback(
    async (args: FunctionArgs<M>, slug?: string): Promise<FunctionReturnType<M>> => {
      const result = await run(args);
      const next = (result as { slug?: unknown } | null)?.slug;
      const slugs = [slug, next].filter((s): s is string => typeof s === "string");
      // the change is saved either way
      await refreshCatalog(slugs).catch(() => undefined);
      return result;
    },
    [run],
  );
}
