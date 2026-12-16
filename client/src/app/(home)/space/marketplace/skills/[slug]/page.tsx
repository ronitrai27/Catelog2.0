import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { loadSkillPage } from "@/modules/space/catalog/catalog-cache";
import { SkillPageView } from "@/modules/space/components/skills/skill-page-view";

export const metadata = { title: "Skill" };

async function SkillLoader({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <SkillPageView skill={await loadSkillPage(slug)} />;
}

// Params and the cached read are request-time data, so they stream in behind this placeholder
export default function SkillPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="flex-1 overflow-hidden">
          <Skeleton className="h-40 sm:h-48 w-full rounded-none" />
          <div className="mx-auto max-w-4xl px-6 -mt-10 space-y-4">
            <Skeleton className="size-20 rounded-2xl" />
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-full max-w-2xl" />
          </div>
        </div>
      }
    >
      <SkillLoader params={params} />
    </Suspense>
  );
}
