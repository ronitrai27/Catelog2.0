"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePaginatedQuery, useQuery } from "convex/react";
import { toast } from "sonner";
import { Key, BookAlert, Plus, FileText, Loader2 } from "lucide-react";
import { useListingMutation } from "@/hooks/use-listing-mutation";
import { Loupe } from "@lucasmarkes/hairline/react";
import { AgentOnboardingDialog } from "@/modules/space/components/agent-onboarding-dialog";
import { AgentCard, type AgentWithPricing } from "@/modules/space/components/agent-card";
import { AgentDetailSheet } from "@/modules/space/components/agent-detail-sheet";
import { DeleteAgentDialog } from "@/modules/space/components/delete-agent-dialog";
import { CreatorStats } from "@/modules/space/components/creator-stats";
import { Button } from "@/components/ui/button";
import { RainbowButton } from "@/components/ui/rainbow-button";
import { Skeleton } from "@/components/ui/skeleton";
import { CardDitherBackground } from "@/components/ui/card-dither-background";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { api } from "../../../../../../convex/_generated/api";

/** Agents fetched at first, and again with each "Load more". */
const PAGE_SIZE = 6;

export default function MyAgentsPage() {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const markActive = useListingMutation(api.agents.markActive);
  const reactivate = (agent: AgentWithPricing) =>
    toast.promise(markActive({ agentId: agent._id }, agent.slug), {
      loading: "Bringing your agent back…",
      success: "Agent is active again",
      error: (e) =>
        (e instanceof Error ? e.message.replace(/^[\s\S]*Uncaught Error:\s*/, "").split("\n")[0] : "") ||
        "Could not mark the agent active.",
    });

  const [tab, setTab] = useState<"active" | "inactive">("active");
  const summary = useQuery(api.agents.mineSummary);
  const { results, status, loadMore } = usePaginatedQuery(
    api.agents.listMinePage,
    { active: tab === "active" },
    { initialNumItems: PAGE_SIZE },
  );
  const agents = results as AgentWithPricing[];
  const loading = summary === undefined;
  const hasAgents = !!summary && summary.total > 0;
  const tabTotal = summary ? (tab === "active" ? summary.active : summary.total - summary.active) : 0;
  // Looked up from the live list so the sheet updates if the agent changes
  const selected = agents.find((a) => a._id === selectedId) ?? null;
  const toDelete = agents.find((a) => a._id === deleteId) ?? null;

  return (
    <div className="flex-1 h-full overflow-y-auto scrollbar-thin px-10 py-8 bg-background flex flex-col">
      <div className="max-w-7xl w-full mx-auto flex-1 flex flex-col space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="max-w-2xl">
            {hasAgents ? (
              <>
                <h1 className="text-3xl font-semibold tracking-tight text-foreground">
                  Agents
                </h1>
                <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                  Register your agents, set how they are priced and keep an eye on how they perform on the
                  marketplace.
                </p>
              </>
            ) : (
              <>
                <h1 className="text-3xl font-semibold tracking-tight text-foreground">
                  Ready to Turn your AI agents into recurring revenue?
                </h1>
                <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                  Bring your own server (BYOS) with zero code lock-in. Connect your
                  Catelog SDK endpoint, register in Catelog Marketplace, and start
                  monetizing calls from developers worldwide in minutes.
                </p>
              </>
            )}
          </div>
          {hasAgents && (
            <div className="shrink-0 flex items-center gap-2">
              <Link
                href="/space/creator/skills?new=1"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-background px-4 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted cursor-pointer"
              >
                <FileText className="size-3.5" />
                Add Skill
              </Link>
              <RainbowButton
                type="button"
                size="sm"
                onClick={() => setOpen(true)}
                className="h-9 rounded-md px-4 text-xs font-medium cursor-pointer gap-1.5"
              >
                <Plus className="size-3.5" />
                Register agent
              </RainbowButton>
            </div>
          )}
        </div>

        {loading && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-32 rounded-xl" />
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-60 rounded-xl" />
              ))}
            </div>
          </>
        )}

        {hasAgents && (
          <>
            <CreatorStats {...summary} />

            <section className="space-y-4">
              <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="w-full space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-foreground">
                    Registered agents
                    <span className="ml-2 text-xs font-normal text-muted-foreground">{summary.total}</span>
                  </h2>

                  <TabsList>
                    <TabsTrigger value="active" className="cursor-pointer gap-1.5 px-3 text-xs">
                      Active
                      <span className="rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-[10px] font-normal">
                        {summary.active}
                      </span>
                    </TabsTrigger>
                    <TabsTrigger value="inactive" className="cursor-pointer gap-1.5 px-3 text-xs">
                      Un-active
                      <span className="rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-[10px] font-normal">
                        {summary.total - summary.active}
                      </span>
                    </TabsTrigger>
                  </TabsList>
                </div>

                <TabsContent value={tab} className="mt-0">
                  {status === "LoadingFirstPage" ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {[0, 1, 2].map((i) => (
                        <Skeleton key={i} className="h-60 rounded-xl" />
                      ))}
                    </div>
                  ) : agents.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border py-10 flex flex-col items-center justify-center gap-2 text-center">
                      <div className="w-56">
                        <Loupe />
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {tab === "active" ? "No active agents" : "No un-active agents"}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {agents.map((a) => (
                          <AgentCard
                            key={a._id}
                            agent={a}
                            onOpen={() => setSelectedId(a._id)}
                            onDelete={() => setDeleteId(a._id)}
                            onMarkActive={tab === "inactive" ? () => reactivate(a) : undefined}
                          />
                        ))}
                      </div>
                      {status !== "Exhausted" && (
                        <div className="flex flex-col items-center gap-2 pt-6">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={status === "LoadingMore"}
                            onClick={() => loadMore(PAGE_SIZE)}
                            className="h-9 px-5 text-xs cursor-pointer"
                          >
                            {status === "LoadingMore" && <Loader2 className="size-3.5 animate-spin" />}
                            Load more
                          </Button>
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            Showing {agents.length} of {tabTotal}
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </TabsContent>
              </Tabs>
            </section>
          </>
        )}

        {!loading && !hasAgents && (
          <>
            {/* Before you start - Top Empty State Banner with Dither Pixel Animation at right end */}
            <div className="relative overflow-hidden flex items-start gap-3 rounded-lg border border-zinc-200 dark:border-neutral-800 bg-white dark:bg-card p-4 shadow-2xs">
              <div className="absolute -bottom-2 -right-2 w-72 h-36 pointer-events-none overflow-hidden [mask-image:radial-gradient(ellipse_at_bottom_right,black_35%,transparent_75%)] opacity-100">
                <CardDitherBackground />
              </div>

              <div className="relative z-10 size-8 rounded-md border border-zinc-300 dark:border-zinc-700 bg-background/90 flex items-center justify-center shrink-0 shadow-2xs">
                <Key className="size-4 text-foreground" />
              </div>
              <div className="relative z-10 min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">
                  Before you start
                </p>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Ensure your server has the Catelog SDK running and an active API
                  secret key. Ready to connect? Or check the quickstart guide.
                </p>
                <div className="mt-3">
                  <Link href="/docs">
                    <Button size="sm" className="text-xs gap-1.5 cursor-pointer">
                      <span>View docs</span>
                      <BookAlert className="size-3.5" />
                    </Button>
                  </Link>
                </div>
              </div>
            </div>

            {/* Center Empty State: Hairline Loupe + 2 Action Buttons */}
            <div className="flex-1 flex flex-col items-center justify-center py-6 gap-6">
              <div className="w-80">
                <Loupe />
              </div>

              <div className="flex flex-col items-center gap-2 -mt-4">
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="h-9 rounded-md px-4 text-xs font-medium cursor-pointer"
                  >
                    Add Agent
                  </Button>
                  <Link href="/space/creator/skills?new=1">
                    <Button
                      type="button"
                      className="h-9 rounded-md px-4 text-xs font-medium cursor-pointer"
                    >
                      Register Agent Skill
                    </Button>
                  </Link>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Agents: SDK · No-Code · Open-source
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      <AgentDetailSheet
        agent={selected}
        onOpenChange={(o) => !o && setSelectedId(null)}
        onDelete={(a) => {
          setSelectedId(null);
          setDeleteId(a._id);
        }}
      />
      <DeleteAgentDialog agent={toDelete} onOpenChange={(o) => !o && setDeleteId(null)} />
      <AgentOnboardingDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
