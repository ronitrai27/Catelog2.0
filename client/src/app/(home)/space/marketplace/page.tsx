import { Suspense } from "react";
import { connection } from "next/server";
import { loadMarketplace } from "@/modules/space/catalog/catalog-cache";
import { Skeleton } from "@/components/ui/skeleton";
import { MarketplaceTable } from "@/modules/space/components/marketplace/marketplace-table";

export const metadata = { title: "Marketplace" };

/** The lists come from Redis (up to an hour old), not from Convex on every visit. */
async function MarketplaceLoader() {
  await connection(); // read per request, never at build time
  const { agents, skills } = await loadMarketplace();
  return <MarketplaceTable agentRows={agents} skillRows={skills} />;
}

export default function MarketplacePage() {
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col gap-5 p-8">
      <header className="flex shrink-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Marketplace</h1>
        <p className="text-sm text-muted-foreground">Browse every agent on Catelog. Sort by rating, price or runs.</p>
      </header>
      {/* the rows stream in; useSearchParams (the table's shareable URL state) needs the boundary too */}
      <Suspense fallback={<Skeleton className="min-h-0 w-full flex-1 rounded-lg" />}>
        <MarketplaceLoader />
      </Suspense>
    </div>
  );
}
