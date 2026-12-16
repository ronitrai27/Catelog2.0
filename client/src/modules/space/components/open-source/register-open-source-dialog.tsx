"use client";

import { useListingMutation } from "@/hooks/use-listing-mutation";
import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { api } from "../../../../../convex/_generated/api";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CircleCheck,
  CircleX,
  Cpu,
  FileSignature,
  FileText,
  FolderGit2,
  GitCommitHorizontal,
  GitFork,
  Images,
  Loader2,
  Lock,
  RefreshCw,
  ScanSearch,
  Star,
  Tag,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { ScanResponse, ScanResult } from "@/app/api/opensource/scan/route";
import { VectorScan } from "./vector-scan";
import { ReadmeView } from "./readme-view";
import { ProfileStep, draftFromScan, profileProblem, type ProfileDraft } from "./profile-step";
import { AssetsStep, EMPTY_ASSETS, revokeAssets, type AssetsDraft } from "./assets-step";
import { AgreementStep, EMPTY_AGREEMENT, agreementOk, type AgreementDraft } from "./agreement-step";

const STEPS = [
  { id: "repository", label: "Repository", icon: FolderGit2 },
  { id: "profile", label: "Profile", icon: Cpu },
  { id: "assets", label: "Assets", icon: Images },
  { id: "agreement", label: "Agreement", icon: FileSignature },
] as const;

const STEP_COPY = [
  {
    title: "Submit your GitHub repository",
    sub: "We'll fetch everything we can from the repository, so you don't have to type it.",
  },
  {
    title: "Agent profile",
    sub: "Check what we found and fill in the rest. Anything from your catelog.toml is already filled in.",
  },
  {
    title: "Screenshots and demo",
    sub: "Show people what your agent does. Add up to 5 screenshots and 1 demo video.",
  },
  {
    title: "Legal notice",
    sub: "Read the notice to the end, then type CONFIRM to accept it.",
  },
] as const;

const SCAN_STAGES = [
  "Reading repository",
  "Checking license",
  "Fetching README",
  "Looking for catelog.toml",
] as const;

const MIN_SCAN_MS = 2000;
const REPO_RE = /^https:\/\/(www\.)?github\.com\/[\w.-]+\/[\w.-]+(\.git)?(\/.*)?$/i;

type Phase = "idle" | "scanning" | "done";

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact" }).format(n);
const ago = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true });

const ACTIVITY_LABEL: Record<ScanResult["activity"], { text: string; tone: "good" | "warn" | "bad" }> = {
  active: { text: "Actively maintained", tone: "good" },
  maintained: { text: "Maintained", tone: "good" },
  slow: { text: "Slow activity", tone: "warn" },
  inactive: { text: "Inactive", tone: "bad" },
};

function DocsButton({ className }: { className?: string }) {
  return (
    <Link
      href="/docs"
      className={`inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background shadow-2xs transition-colors hover:bg-foreground/90 cursor-pointer ${className ?? ""}`}
    >
      <BookOpen className="size-3.5" />
      Read docs
    </Link>
  );
}

type Tone = "good" | "warn" | "bad" | "neutral" | "accent";

function StatusIcon({ tone }: { tone: Tone }) {
  if (tone === "good") return <CircleCheck className="size-4 text-foreground" />;
  if (tone === "bad") return <CircleX className="size-4 text-red-600 dark:text-red-400" />;
  if (tone === "warn") return <AlertTriangle className="size-4 text-foreground" />;
  return <span className="size-4 rounded-full border border-dashed border-muted-foreground/60" />;
}

function CheckRow({
  tone,
  title,
  badge,
  children,
}: {
  tone: Tone;
  title: string;
  badge?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 shrink-0">
        <StatusIcon tone={tone} />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-foreground">{title}</p>
          {badge}
        </div>
        {children && <div className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">{children}</div>}
      </div>
    </div>
  );
}

function Pill({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  const cls = {
    good: "border-border bg-muted text-foreground",
    accent: "border-border bg-muted text-foreground",
    warn: "border-border bg-zinc-200 text-foreground dark:bg-zinc-700",
    bad: "border-red-500/30 bg-red-500/15 text-foreground",
    neutral: "border-border bg-muted text-foreground",
  }[tone];
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`}>
      {children}
    </span>
  );
}

function Stat({ icon: Icon, children }: { icon: typeof Star; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300">
      <Icon className="size-3.5" />
      {children}
    </span>
  );
}

function ResultView({ scan, onRescan }: { scan: ScanResult; onRescan: () => void }) {
  const { repo, manifest } = scan;
  const activity = ACTIVITY_LABEL[scan.activity];
  const m = manifest.status === "valid" ? manifest.data : null;

  return (
    <div className="space-y-5">
      {/* Repository summary */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-2xs">
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={repo.owner.avatar} alt="" className="size-10 shrink-0 rounded-lg border border-border" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={repo.url}
                target="_blank"
                rel="noreferrer"
                className="truncate text-sm font-semibold text-foreground hover:underline"
              >
                {repo.fullName}
              </a>
              <Pill>{repo.owner.type === "Organization" ? "Organization" : "Personal"}</Pill>
              {repo.forkOf && <Pill tone="warn">Fork of {repo.forkOf}</Pill>}
              {repo.archived && <Pill tone="warn">Archived</Pill>}
            </div>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
              {repo.description || "This repository has no description."}
            </p>
          </div>
          <button
            type="button"
            onClick={onRescan}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted"
          >
            <RefreshCw className="size-3" />
            Change
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/70 pt-3">
          <Stat icon={Star}>{compact(repo.stars)}</Stat>
          <Stat icon={GitFork}>{compact(repo.forks)}</Stat>
          {scan.latestCommit && (
            <Stat icon={GitCommitHorizontal}>
              {scan.latestCommit.sha} · {ago(scan.latestCommit.date)}
            </Stat>
          )}
          {scan.latestRelease && <Stat icon={Tag}>{scan.latestRelease.tag}</Stat>}
          {repo.language && <Stat icon={FileText}>{repo.language}</Stat>}
        </div>

        {repo.topics.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {repo.topics.slice(0, 8).map((t) => (
              <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-zinc-700 dark:text-zinc-300">
                {t}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Checks */}
      <div className="divide-y divide-border rounded-xl border border-border bg-card shadow-2xs">
        <CheckRow tone="good" title="Public repository" badge={<Pill tone="good">Passed</Pill>}>
          Owned by <span className="font-medium text-foreground">{repo.owner.login}</span>. Anyone can register a public
          repository; the original maintainer can claim it later.
        </CheckRow>

        {repo.licenseOk ? (
          <CheckRow tone="good" title="Open-source license" badge={<Pill tone="good">{repo.license?.spdx}</Pill>}>
            {repo.license?.name}
          </CheckRow>
        ) : (
          <CheckRow tone="bad" title="Open-source license" badge={<Pill tone="bad">Required</Pill>}>
            {repo.license
              ? `GitHub couldn't match "${repo.license.name}" to a standard license (MIT, Apache-2.0, GPL, BSD…).`
              : "No license file was found."}{" "}
            Ask the maintainer to add a LICENSE file with a recognised open-source license, then scan again.
          </CheckRow>
        )}

        <CheckRow
          tone={manifest.status === "valid" ? "good" : manifest.status === "invalid" ? "warn" : "neutral"}
          title="catelog.toml"
          badge={
            manifest.status === "valid" ? (
              <Pill tone="good">Manifest Valid</Pill>
            ) : manifest.status === "invalid" ? (
              <Pill tone="warn">Needs fixes</Pill>
            ) : (
              <Pill>Not found</Pill>
            )
          }
        >
          {manifest.status === "valid" && (
            <>Found in the repository root and it passed validation. You&apos;ll start with these details pre-filled.</>
          )}
          {manifest.status === "not_found" && (
            <>
              Optional. Without it this agent is listed as{" "}
              <span className="font-medium text-foreground">Community Submitted</span> and you&apos;ll fill in the details by
              hand.
            </>
          )}
          {manifest.status === "invalid" && (
            <div className="space-y-2">
              <p>
                We found the file but it doesn&apos;t validate yet, so it won&apos;t count. The agent can still be listed as{" "}
                <span className="font-medium text-foreground">Community Submitted</span>.
              </p>
              <ul className="space-y-1 rounded-lg border border-border bg-muted/50 p-2.5 font-mono text-[11px]">
                {manifest.issues.slice(0, 6).map((i, k) => (
                  <li key={k} className="flex gap-2">
                    <span className="shrink-0 text-foreground font-semibold">{i.path || "file"}</span>
                    <span className="text-foreground">{i.message}</span>
                  </li>
                ))}
                {manifest.issues.length > 6 && (
                  <li className="text-zinc-700 dark:text-zinc-300">+{manifest.issues.length - 6} more</li>
                )}
              </ul>
              <button
                type="button"
                onClick={onRescan}
                className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground underline underline-offset-2"
              >
                Fix it in the repo and scan again
              </button>
            </div>
          )}
        </CheckRow>

        {scan.readme.found ? (
          <CheckRow tone="good" title="README" badge={<Pill tone="good">Found</Pill>}>
            This becomes the description on your listing page. A preview is below.
          </CheckRow>
        ) : (
          <CheckRow tone="bad" title="README" badge={<Pill tone="bad">Required</Pill>}>
            No README found. Your README is your listing page, so add a README.md to the repository root and scan again.
          </CheckRow>
        )}

        <CheckRow tone={activity.tone} title="Maintenance" badge={<Pill tone={activity.tone}>{activity.text}</Pill>}>
          Last pushed {ago(repo.pushedAt)}
          {scan.latestRelease ? ` · latest release ${scan.latestRelease.tag}` : " · no releases yet"}.
        </CheckRow>
      </div>

      {/* What the manifest declared */}
      {m && (
        <div className="rounded-xl border border-border bg-card p-4 shadow-2xs">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-700 dark:text-zinc-300">Read from catelog.toml</p>
          <dl className="mt-3 grid grid-cols-[110px_1fr] gap-x-4 gap-y-2 text-xs">
            <dt className="text-zinc-700 dark:text-zinc-300">Name</dt>
            <dd className="font-medium text-foreground">{m.agent.name}</dd>
            <dt className="text-zinc-700 dark:text-zinc-300">Runtime</dt>
            <dd className="text-foreground">{m.agent.runtime.join(", ")}</dd>
            {m.stack.models.length > 0 && (
              <>
                <dt className="text-zinc-700 dark:text-zinc-300">Models</dt>
                <dd className="text-foreground">{m.stack.models.join(", ")}</dd>
              </>
            )}
            {m.requirements.env.length > 0 && (
              <>
                <dt className="text-zinc-700 dark:text-zinc-300">Env variables</dt>
                <dd className="font-mono text-[11px] text-foreground">{m.requirements.env.join(", ")}</dd>
              </>
            )}
          </dl>
          <p className="mt-3 border-t border-border/70 pt-3 text-[11px] leading-relaxed text-zinc-700 dark:text-zinc-300">
            Declared by the developer. Catelog doesn&apos;t scan or verify that the code behaves as declared.
          </p>
        </div>
      )}

      {/* Top of the README, so they can see what will be shown */}
      {scan.readme.found && (
        <div className="rounded-xl border border-border bg-card p-4 shadow-2xs">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground">README preview</p>
          <div className="relative mt-3 max-h-56 overflow-hidden">
            <ReadmeView
              markdown={scan.readme.content.slice(0, 1500)}
              repo={repo.fullName}
              branch={repo.defaultBranch}
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-card to-transparent" />
          </div>
          <p className="mt-3 border-t border-border/70 pt-3 text-[11px] leading-relaxed text-zinc-800 dark:text-zinc-200">
            Shown as-is from GitHub. To change it, edit the README in your repository and scan again.
          </p>
        </div>
      )}
    </div>
  );
}

/** Registration for open-source / self-hosted agents. Only step 1 (Repository) is built so far. */
export function RegisterOpenSourceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [url, setUrl] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [stage, setStage] = useState(0);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [profile, setProfile] = useState<ProfileDraft | null>(null);
  const [assets, setAssets] = useState<AssetsDraft>(EMPTY_ASSETS);
  const assetsRef = useRef(assets);
  assetsRef.current = assets;
  const [agreement, setAgreement] = useState<AgreementDraft>(EMPTY_AGREEMENT);
  const [submitting, setSubmitting] = useState(false);
  const registerOpenSource = useListingMutation(api.agents.registerOpenSource);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setUrl("");
    setPhase("idle");
    setStage(0);
    setScan(null);
    setError(null);
    setStep(0);
    setMaxStep(0);
    setProfile(null);
    revokeAssets(assetsRef.current);
    setAssets(EMPTY_ASSETS);
    setAgreement(EMPTY_AGREEMENT);
  }, []);

  useEffect(() => {
    if (open) reset();
    return () => abortRef.current?.abort();
  }, [open, reset]);

  useEffect(() => () => revokeAssets(assetsRef.current), []);

  // Walk the checklist while GitHub is being read; the last stage waits for the real answer.
  useEffect(() => {
    if (phase !== "scanning") return;
    const t = setInterval(() => setStage((s) => Math.min(s + 1, SCAN_STAGES.length - 1)), 520);
    return () => clearInterval(t);
  }, [phase]);

  const trimmed = url.trim();
  const urlOk = REPO_RE.test(trimmed);

  const runScan = async () => {
    if (!urlOk || phase === "scanning") return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPhase("scanning");
    setStage(0);
    setError(null);
    setScan(null);
    try {
      const [res] = await Promise.all([
        fetch(`/api/opensource/scan?url=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal }),
        new Promise((r) => setTimeout(r, MIN_SCAN_MS)),
      ]);
      const data = (await res.json()) as ScanResponse;
      if (!data.ok) {
        setError(data.error);
        setPhase("idle");
        return;
      }
      setStage(SCAN_STAGES.length);
      setScan(data.scan);
      setPhase("done");
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError("Couldn't complete the scan. Check your connection and try again.");
      setPhase("idle");
    }
  };

  const changeRepo = () => {
    setProfile(null);
    setStep(0);
    setMaxStep(0);
    setScan(null);
    setPhase("idle");
    setError(null);
  };

  const repoOk = phase === "done" && !!scan?.repo.licenseOk && !!scan?.readme.found;
  const scanning = phase === "scanning";
  const problem = profile ? profileProblem(profile) : null;
  const unfinished = [...assets.images, ...(assets.video ? [assets.video] : [])].some((a) => a.status !== "ready");
  const canContinue = step === 0 ? repoOk : step === 1 ? !problem : step === 2 ? !unfinished : agreementOk(agreement);

  const submit = async () => {
    if (!scan || !profile || submitting || !agreementOk(agreement)) return;
    setSubmitting(true);
    try {
      await registerOpenSource({
        name: profile.name,
        tagline: profile.tagline,
        repoUrl: scan.repo.url,
        repoFullName: scan.repo.fullName,
        license: scan.repo.license?.spdx ?? undefined,
        defaultBranch: scan.repo.defaultBranch,
        version: scan.latestRelease?.tag,
        categories: profile.categories,
        runtime: profile.runtime,
        installCommand: profile.installCommand || undefined,
        setupGuide: profile.setupGuide || undefined,
        models: profile.models,
        frameworks: profile.frameworks,
        env: profile.env,
        screenshots: assets.images.flatMap((a) => (a.publicUrl ? [a.publicUrl] : [])),
        videoUrl: assets.video?.publicUrl || undefined,
      });
      toast.success(`${profile.name} is now listed.`);
      onOpenChange(false);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message.replace(/^[\s\S]*Uncaught Error:\s*/, "").split("\n")[0] : "Couldn't save the agent.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const goNext = () => {
    if (step === 0 && scan) {
      // Pre-fill once per repository; going back and forth keeps the dev's edits.
      setProfile((p) => p ?? draftFromScan(scan));
    }
    if (step < 3) {
      setStep(step + 1);
      setMaxStep((m) => Math.max(m, step + 1));
    } else {
      void submit();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(720px,90vh)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 font-sans sm:max-w-5xl"
      >
        <DialogTitle className="sr-only">Register an open-source agent</DialogTitle>
        <DialogDescription className="sr-only">
          Submit a public GitHub repository so people can discover your self-hosted agent.
        </DialogDescription>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)]">
          {/* Left rail */}
          <aside className="hidden min-h-0 flex-col border-r border-border bg-muted/40 p-6 md:flex">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">Register agent</h2>
            </div>

            <ol className="mt-6 space-y-1">
              {STEPS.map((s, i) => {
                const active = i === step;
                const done = i < step || (i === 0 && step === 0 && repoOk);
                const reachable = i <= maxStep && !scanning;
                const Icon = s.icon;
                return (
                  <li
                    key={s.id}
                    aria-current={active ? "step" : undefined}
                    onClick={() => reachable && !active && setStep(i)}
                    className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                      active
                        ? "border border-border bg-card font-medium text-foreground shadow-2xs"
                        : "border border-transparent text-foreground"
                    } ${reachable && !active ? "cursor-pointer hover:bg-card/70" : ""}`}
                  >
                    {active && <span className="absolute -left-[25px] top-2.5 h-6 w-1 rounded-r-full bg-violet-500" />}
                    <Icon className="size-4 shrink-0" />
                    <span className="flex-1">{s.label}</span>
                    {done ? (
                      <span className="flex size-5 items-center justify-center rounded-full bg-violet-500 text-white">
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    ) : !reachable && !active ? (
                      <Lock className="size-3 text-zinc-600 dark:text-zinc-400" />
                    ) : null}
                  </li>
                );
              })}
            </ol>

            {/* Description, or the scan animation while GitHub is being read */}
            <div className="mt-6 min-h-0 flex-1">
              {scanning && step === 0 ? (
                <div className="space-y-4">
                  <div className="overflow-hidden rounded-xl border border-border bg-card p-3 text-foreground shadow-2xs">
                    <VectorScan className="h-auto w-full" />
                  </div>
                  <ul className="space-y-2">
                    {SCAN_STAGES.map((label, i) => {
                      const state = i < stage ? "done" : i === stage ? "active" : "wait";
                      return (
                        <li
                          key={label}
                          className={`flex items-center gap-2.5 text-xs ${
                            state === "wait" ? "text-zinc-500 dark:text-zinc-400" : "text-foreground"
                          }`}
                        >
                          {state === "done" ? (
                            <Check className="size-3.5 text-violet-600 dark:text-violet-400" strokeWidth={3} />
                          ) : state === "active" ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <span className="size-3.5 rounded-full border border-border" />
                          )}
                          {label}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-sm font-medium text-foreground">How to register?</span>
                  <DocsButton />
                </div>
              )}
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-foreground">Step {step + 1} of 4</p>
              <div className="h-1.5 overflow-hidden rounded-full bg-border">
                <div
                  className="h-full rounded-full bg-violet-500 transition-all duration-500"
                  style={{
                    width: step > 0 ? `${(step + 1) * 25}%` : repoOk ? "25%" : scanning ? "15%" : "8%",
                  }}
                />
              </div>
            </div>
          </aside>

          {/* Right content */}
          <section className="flex min-h-0 min-w-0 flex-col">
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-8 py-5">
              <div>
                <h2 className="text-xl font-semibold tracking-tight text-foreground">{STEP_COPY[step].title}</h2>
                <p className="mt-1 text-sm text-zinc-800 dark:text-zinc-200">{STEP_COPY[step].sub}</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label="Close"
                  className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-muted text-zinc-700 dark:text-zinc-300 transition-colors hover:bg-border hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
              {step === 1 && profile && scan && <ProfileStep draft={profile} onChange={setProfile} scan={scan} />}
              {step === 2 && <AssetsStep assets={assets} setAssets={setAssets} />}
              {step === 3 && <AgreementStep value={agreement} onChange={setAgreement} />}
              {step === 0 && phase !== "done" && (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <label htmlFor="repo-url" className="text-sm font-medium text-foreground">
                      Repository URL
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <GithubMark className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-700 dark:text-zinc-300" />
                        <input
                          id="repo-url"
                          value={url}
                          disabled={scanning}
                          onChange={(e) => {
                            setUrl(e.target.value);
                            setError(null);
                          }}
                          onKeyDown={(e) => e.key === "Enter" && runScan()}
                          placeholder="https://github.com/owner/repository"
                          spellCheck={false}
                          autoFocus
                          className="h-10 w-full rounded-lg border border-zinc-300 bg-background pl-9 pr-3 text-sm text-foreground shadow-2xs outline-none transition-all placeholder:text-zinc-500 focus:border-foreground focus:ring-2 focus:ring-foreground/10 disabled:opacity-60 dark:border-zinc-700 dark:placeholder:text-zinc-400"
                        />
                      </div>
                      <Button type="button" disabled={!urlOk || scanning} onClick={runScan} className="h-10 cursor-pointer gap-1.5 text-xs">
                        {scanning ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch className="size-4" />}
                        {scanning ? "Scanning…" : "Scan repository"}
                      </Button>
                    </div>
                    {error ? (
                      <p className="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                        <CircleX className="size-3.5" />
                        {error}
                      </p>
                    ) : trimmed && !urlOk ? (
                      <p className="text-xs text-zinc-700 dark:text-zinc-300">
                        Use the full address, like https://github.com/owner/repository.
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-xl border border-border bg-card shadow-2xs">
                    <p className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-700 dark:text-zinc-300">
                      What we check
                    </p>
                    <ul className="divide-y divide-border text-sm">
                      {[
                        ["Public repository", "Anyone can submit one, even if they didn't write it.", "Required"],
                        ["Open-source license", "MIT, Apache-2.0, GPL, BSD and other recognised licenses.", "Required"],
                        ["README", "Your README is shown as the description on your listing page.", "Required"],
                        ["catelog.toml", "Optional. A valid manifest earns the Manifest Valid badge.", "Optional"],
                      ].map(([title, body, tag]) => (
                        <li key={title} className="flex items-start gap-3 px-4 py-3">
                          <span className="mt-0.5 flex size-4 items-center justify-center rounded-full border border-border">
                            <span className="size-1.5 rounded-full bg-muted-foreground/60" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-foreground">{title}</p>
                            <p className="text-xs text-zinc-700 dark:text-zinc-300">{body}</p>
                          </div>
                          <Pill tone={tag === "Required" ? "accent" : "neutral"}>{tag}</Pill>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {step === 0 && phase === "done" && scan && <ResultView scan={scan} onRescan={changeRepo} />}
            </div>

            <footer className="flex shrink-0 items-center justify-between border-t border-border bg-card/50 px-8 py-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => (step === 0 ? onOpenChange(false) : setStep(step - 1))}
                className="cursor-pointer"
              >
                {step === 0 ? "Cancel" : "Back"}
              </Button>
              <div className="flex items-center gap-3">
                {step === 0 && phase === "done" && !repoOk && (
                  <span className="hidden text-[11px] font-medium text-zinc-800 dark:text-zinc-200 sm:inline">
                    {scan?.repo.licenseOk ? "A README is required to continue." : "An open-source license is required to continue."}
                  </span>
                )}
                {step === 2 && unfinished && (
                  <span className="hidden text-[11px] font-medium text-zinc-800 dark:text-zinc-200 sm:inline">
                    Wait for uploads to finish, or remove any that failed.
                  </span>
                )}
                {step === 1 && problem && (
                  <span className="hidden text-[11px] font-medium text-zinc-800 dark:text-zinc-200 sm:inline">
                    {problem}
                  </span>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={!canContinue || submitting}
                  onClick={goNext}
                  className="cursor-pointer gap-1.5"
                >
                  {step === 3 ? (submitting ? "Saving…" : "Accept and submit") : "Continue"}
                  {submitting ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
                </Button>
              </div>
            </footer>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
