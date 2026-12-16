"use client";

import { useListingMutation } from "@/hooks/use-listing-mutation";
import React, { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { toast } from "sonner";
import { formatDistanceToNowStrict } from "date-fns";
import Link from "next/link";
import { Bot, ExternalLink, FileArchive, Plus, Trash2 } from "lucide-react";
import { Loupe } from "@lucasmarkes/hairline/react";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { RainbowButton } from "@/components/ui/rainbow-button";
import { Skeleton } from "@/components/ui/skeleton";
import { SKILL_CATEGORIES, SKILL_REVIEW_HOURS } from "@/lib/skill-meta";
import { RegisterSkillDialog } from "./register-skill-dialog";
import { SkillLogo } from "./skill-logo";

type SkillRow = Omit<Doc<"skills">, "skillMd">;

const categoryLabel = (id: string) => SKILL_CATEGORIES.find((c) => c.id === id)?.label ?? id;

function StatusPill({ skill }: { skill: SkillRow }) {
  if (skill.status === "published") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-foreground">
        <span className="size-1.5 rounded-full bg-emerald-500" />
        Published
      </span>
    );
  }
  const left = skill.reviewEndsAt - Date.now();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-foreground" title={`Review window: ${SKILL_REVIEW_HOURS} hours`}>
      <span className="size-1.5 rounded-full bg-amber-500" />
      Under review
      <span className="text-zinc-600 dark:text-zinc-400">
        {left > 0 ? `· ${formatDistanceToNowStrict(skill.reviewEndsAt)} left` : "· finishing up"}
      </span>
    </span>
  );
}

function SkillCard({ skill, onRemove }: { skill: SkillRow; onRemove: () => void }) {
  const src = skill.source;
  return (
    <div className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-2xs">
      <div className="flex items-start gap-4">
        <SkillLogo color={skill.logoColor} className="h-14 w-auto shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{skill.name}</p>
          <div className="mt-1">
            <StatusPill skill={skill} />
          </div>
        </div>
      </div>

      <p className="mt-4 line-clamp-3 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">{skill.description}</p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {skill.categories.map((c) => (
          <span key={c} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground">
            {categoryLabel(c)}
          </span>
        ))}
        <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-zinc-700 dark:text-zinc-300">{skill.license}</span>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3">
        {src.type === "github" ? (
          <a
            href={`${src.repoUrl}/tree/${src.branch}${src.path ? `/${src.path}` : ""}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 text-xs text-zinc-700 hover:text-foreground dark:text-zinc-300"
          >
            <ExternalLink className="size-3.5 shrink-0" />
            <span className="truncate">{src.repoFullName}</span>
          </a>
        ) : (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300">
            <FileArchive className="size-3.5 shrink-0" />
            <span className="truncate">{src.fileName}</span>
          </span>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onRemove} className="h-7 cursor-pointer gap-1 px-2 text-xs text-red-600 hover:text-red-600">
          <Trash2 className="size-3.5" />
          Remove
        </Button>
      </div>
    </div>
  );
}

export function SkillsView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // "Add Skill" on the agents page lands here with ?new=1; clean the URL once the dialog is closed.
  const [open, setOpen] = useState(params.get("new") === "1");
  const setDialog = (o: boolean) => {
    setOpen(o);
    if (!o && params.get("new")) router.replace(pathname);
  };

  const skills = useQuery(api.skills.listMine) as SkillRow[] | undefined;
  const remove = useListingMutation(api.skills.remove);
  const loading = skills === undefined;
  const has = !!skills && skills.length > 0;

  const onRemove = (s: SkillRow) => {
    if (!window.confirm(`Remove "${s.name}" from the marketplace?`)) return;
    toast.promise(remove({ skillId: s._id }, s.slug), {
      loading: "Removing…",
      success: "Skill removed",
      error: "Couldn't remove the skill.",
    });
  };

  return (
    <div className="flex-1 h-full overflow-y-auto scrollbar-thin px-10 py-8 bg-background flex flex-col">
      <div className="max-w-7xl w-full mx-auto flex-1 flex flex-col space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">Skills</h1>
            <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
              Publish SKILL.md packages from GitHub or a ZIP. Skills are free to list, and every new skill stays under Catelog review for{" "}
              {SKILL_REVIEW_HOURS} hours.
            </p>
          </div>
          {has && (
            <div className="shrink-0 flex items-center gap-2">
              <Link
                href="/space/creator/my-agents"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-background px-4 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted cursor-pointer"
              >
                <Bot className="size-3.5" />
                Register agent
              </Link>
              <RainbowButton type="button" size="sm" onClick={() => setDialog(true)} className="h-9 rounded-md px-4 text-xs font-medium cursor-pointer gap-1.5">
                <Plus className="size-3.5" />
                Add Skill
              </RainbowButton>
            </div>
          )}
        </div>

        {loading && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-52 rounded-xl" />
            ))}
          </div>
        )}

        {has && (
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-foreground">
              Your skills
              <span className="ml-2 text-xs font-normal text-muted-foreground">{skills.length}</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {skills.map((s) => (
                <SkillCard key={s._id} skill={s} onRemove={() => onRemove(s)} />
              ))}
            </div>
          </section>
        )}

        {!loading && !has && (
          <div className="flex-1 flex flex-col items-center justify-center py-6 gap-6">
            <div className="w-72">
              <Loupe />
            </div>
            <div className="flex flex-col items-center gap-2 -mt-4">
              <div className="flex items-center gap-3">
                <Button type="button" onClick={() => setDialog(true)} className="h-9 rounded-md px-4 text-xs font-medium cursor-pointer">
                  Add Skill
                </Button>
                <Link
                  href="/space/creator/my-agents"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-background px-4 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted cursor-pointer"
                >
                  <Bot className="size-3.5" />
                  Register agent
                </Link>
              </div>
              <p className="text-[11px] text-muted-foreground">GitHub repository · Skill folder · ZIP upload</p>
            </div>
          </div>
        )}
      </div>

      <RegisterSkillDialog open={open} onOpenChange={setDialog} />
    </div>
  );
}
