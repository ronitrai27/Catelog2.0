"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { FileArchive, FileText, Scale, Wrench } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { Skeleton } from "@/components/ui/skeleton";
import { SKILL_CATEGORIES } from "@/lib/skill-meta";
import { tagIcon } from "@/lib/tag-icons";
import { formatBytes } from "@/lib/skill-package";
import { fmtDate } from "@/lib/agent-display";
import { AgentRating } from "../agent-rating";
import { AgentBanner } from "../agent-page/agent-banner";
import { AgentReviews } from "../agent-page/agent-reviews";
import { IsoDetails, IsoHowTo, IsoReviews, IsoSkillMd } from "../agent-page/iso-icons";
import { ReadmeView } from "../open-source/readme-view";
import { RepoStats, VisitButton } from "../agent-page/self-hosted-sections";
import { SkillLogo } from "./skill-logo";

function Row({
  label,
  icon: Icon,
  children,
  id,
}: {
  id?: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="py-4 scroll-mt-4">
      <h2 className="mb-4 flex items-center gap-1.5 text-sm font-semibold text-foreground">
        <Icon className="size-6 shrink-0" />
        {label}
      </h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** SKILL.md without its frontmatter, which the page shows as details instead. */
const stripFrontmatter = (md: string) => md.replace(/^﻿?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "").trim();

function Loading() {
  return (
    <div className="flex-1 overflow-hidden">
      <Skeleton className="h-40 sm:h-48 w-full rounded-none" />
      <div className="mx-auto max-w-4xl px-6 -mt-10 space-y-4">
        <Skeleton className="size-20 rounded-2xl" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-full max-w-2xl" />
      </div>
    </div>
  );
}

export function SkillPageView({ slug }: { slug: string }) {
  const skill = useQuery(api.skills.getBySlug, { slug });

  if (skill === undefined) return <Loading />;
  if (skill === null) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
        <p className="text-lg font-semibold text-foreground">Skill not found</p>
        <p className="text-sm text-muted-foreground">It may have been removed by its creator.</p>
        <Link href="/space/marketplace" className="text-sm font-medium text-foreground underline underline-offset-2">
          Back to the marketplace
        </Link>
      </div>
    );
  }

  const src = skill.source;
  const github = src.type === "github" ? src : null;
  const sourceUrl = github ? `${github.repoUrl}/tree/${github.branch}${github.path ? `/${github.path}` : ""}` : null;
  const body = stripFrontmatter(skill.skillMd);
  const details: [string, React.ReactNode][] = [
    ["License", skill.license],
    ["Version", skill.version ?? "latest"],
    ["Files", `${skill.fileCount} · ${formatBytes(skill.sizeBytes)}`],
    ["Source", github ? `${github.repoFullName}${github.path ? ` / ${github.path}` : ""}` : `ZIP upload (${(src as { fileName: string }).fileName})`],
    ...(skill.compatibility ? ([["Compatibility", skill.compatibility]] as [string, React.ReactNode][]) : []),
    ...(skill.allowedTools ? ([["Allowed tools", <span key="t" className="font-mono text-xs">{skill.allowedTools}</span>]] as [string, React.ReactNode][]) : []),
  ];

  return (
    <div className="flex-1 h-full overflow-y-auto scrollbar-thin bg-background">
      <AgentBanner />

      <div className="mx-auto w-full max-w-250 px-6 pb-16">
        <header className="-mt-10 relative">
          <div className="flex items-end justify-between gap-4">
            <span className="flex size-20 items-center justify-center rounded-2xl border-4 border-background bg-background">
              <SkillLogo color={skill.logoColor} className="h-16 w-auto" />
            </span>
            <div className="flex items-center gap-10 pb-1 pt-1">
              <AgentRating value={skill.ratingAvg} reviewCount={skill.ratingCount} scrollTo="agent-reviews" />
              {sourceUrl && <VisitButton url={sourceUrl} />}
            </div>
          </div>

          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-foreground">{skill.name}</h1>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-primary">
            <span className="inline-flex items-center gap-1.5">
              {skill.owner.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={skill.owner.image} alt={skill.owner.name} className="size-4 rounded-full object-cover" />
              ) : (
                <span className="flex size-4 items-center justify-center rounded-full bg-muted text-[9px] font-medium text-muted-foreground">
                  {skill.owner.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
              )}
              {skill.owner.name}
            </span>
            <span>·</span>
            <span>{skill.version ?? "latest"}</span>
            <span>·</span>
            <span>Listed {fmtDate(skill.createdAt)}</span>
            {skill.status === "under_review" && (
              <>
                <span>·</span>
                <span className="text-amber-600">Under review</span>
              </>
            )}
          </div>

          <p className="mt-4 line-clamp-4 max-w-2xl text-sm leading-relaxed text-foreground" title={skill.description}>
            {skill.description}
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex flex-wrap gap-1.5">
              {skill.categories.map((id) => {
                const Icon = tagIcon(id);
                return (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-[11px] text-black"
                  >
                    <Icon className="size-3.5 text-neutral-800" />
                    {SKILL_CATEGORIES.find((c) => c.id === id)?.label ?? id}
                  </span>
                );
              })}
            </div>
            {github ? <RepoStats repo={github.repoFullName} /> : <span className="text-sm font-semibold text-foreground">Free</span>}
          </div>
        </header>

        <div className="mt-5">
          <Row label="Details" icon={IsoDetails}>
            <dl className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2">
              {details.map(([k, val]) => (
                <div key={k} className="flex items-baseline gap-3 bg-background px-4 py-2.5">
                  <dt className="w-28 shrink-0 text-xs text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 break-words text-sm text-foreground">{val}</dd>
                </div>
              ))}
            </dl>
          </Row>

          <Row label="SKILL.md" icon={IsoSkillMd}>
            {body ? (
              <ReadmeView markdown={body} repo={github?.repoFullName ?? ""} branch={github?.branch ?? "main"} />
            ) : (
              <p className="text-sm text-muted-foreground">This skill has no instructions.</p>
            )}
          </Row>

          <Row label="How to use" icon={IsoHowTo}>
            <ul className="space-y-2 text-sm text-foreground">
              <li className="flex items-start gap-2.5">
                <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                Download the skill folder{github ? " from the repository" : " from the ZIP"} and put it in your agent&apos;s skills directory.
              </li>
              <li className="flex items-start gap-2.5">
                <Wrench className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                Your agent reads SKILL.md and loads the skill when its description matches the task.
              </li>
              <li className="flex items-start gap-2.5">
                <Scale className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                Check the {skill.license} license, and read bundled scripts before you run them.
              </li>
              {src.type === "zip" && src.packageUrl && (
                <li className="flex items-start gap-2.5">
                  <FileArchive className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <a href={src.packageUrl} className="font-medium underline underline-offset-2">
                    Download {src.fileName}
                  </a>
                </li>
              )}
            </ul>
          </Row>

          <Row id="agent-reviews" label="Reviews" icon={IsoReviews}>
            <AgentReviews slug={skill.slug} initial={[]} kind="skill" ratingAvg={skill.ratingAvg} ratingCount={skill.ratingCount} />
          </Row>
        </div>
      </div>
    </div>
  );
}
