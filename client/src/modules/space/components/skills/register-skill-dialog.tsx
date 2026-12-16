"use client";

import { useListingMutation } from "@/hooks/use-listing-mutation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  BookOpen,
  Check,
  CircleCheck,
  CircleX,
  FileArchive,
  FileCheck2,
  FileSignature,
  FolderGit2,
  Loader2,
  Lock,
  ScanSearch,
  ShieldCheck,
  Tags,
  Upload,
  X,
} from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { InspectResponse, SkillCandidate, SkillSource } from "@/app/api/skills/inspect/route";
import {
  randomSkillLogoColor,
  SKILL_CATEGORIES,
  SKILL_DESCRIPTION_MAX,
  SKILL_LICENSES,
  SKILL_REVIEW_HOURS,
  SKILL_ZIP_MAX_BYTES,
  type SkillCheck,
} from "@/lib/skill-meta";
import { formatBytes } from "@/lib/skill-package";
import { SkillLogo } from "./skill-logo";

const STEPS = [
  { id: "source", label: "Source", icon: FolderGit2 },
  { id: "details", label: "Details", icon: Tags },
  { id: "checks", label: "Checks", icon: ShieldCheck },
  { id: "legal", label: "Legal", icon: FileSignature },
] as const;

const STEP_COPY = [
  {
    title: "Submit your skill",
    sub: "Point us at a GitHub repository or skill folder, or upload a ZIP. We find and validate SKILL.md for you.",
  },
  {
    title: "Skill details",
    sub: "Name and description come from your SKILL.md. Choose where it belongs and how it is licensed.",
  },
  {
    title: "Quality and compatibility",
    sub: "Automatic checks on your package. Fix anything marked as failing, then continue.",
  },
  {
    title: "Legal notice and publishing",
    sub: "Read the notice to the end, then type CONFIRM to publish.",
  },
] as const;

const GH_RE = /^https:\/\/(www\.)?github\.com\/[\w.-]+\/[\w.-]+(\.git)?(\/.*)?$/i;
const CONFIRM_WORD = "CONFIRM";
const OTHER = "__other";

type Mode = "github" | "zip";
type Phase = "idle" | "inspecting" | "done";

const NOTICE: Array<{ title: string; body: string[] }> = [
  {
    title: "1. What you are publishing",
    body: [
      "You are asking Catelog to list an agent skill: a folder with a SKILL.md file and any files it needs. Skills are free listings. Catelog shows information about your skill and links to its source. Catelog does not run your skill.",
    ],
  },
  {
    title: "2. Your right to publish it",
    body: [
      "You confirm that you wrote the skill or have the right to publish it under the license you chose, and that nothing in it infringes anyone else's rights. If you are not the author, you must respect the license and credit the author.",
    ],
  },
  {
    title: "3. The 48-hour review",
    body: [
      `Your skill goes live as soon as you publish it and stays under Catelog review for ${SKILL_REVIEW_HOURS} hours. During that time we check the package for quality, compatibility, malicious or deceptive content and license problems. A skill that passes is marked as published. A skill that fails may be changed, hidden or removed at any time, with or without notice.`,
    ],
  },
  {
    title: "4. Accuracy",
    body: [
      "The name, description, category and license must be accurate and not misleading. Do not include secrets, API keys, passwords or private URLs anywhere in the skill or its files.",
    ],
  },
  {
    title: "5. Safety",
    body: [
      "A skill must not contain malware, hidden data collection, prompt-injection aimed at users or their agents, or instructions designed to cause harm. Bundled scripts must do what the skill says they do. Catelog's checks are not an audit or a security guarantee, and people who use your skill do so at their own risk.",
    ],
  },
  {
    title: "6. Your responsibility",
    body: [
      "You are responsible for your skill, its documentation and its updates. If the source repository is deleted, made private or its license changes, the listing may be removed.",
    ],
  },
  {
    title: "7. Removal",
    body: [
      "Catelog may change, hide or remove a listing at any time, for example if it breaks this notice or a valid complaint is received. You may remove your own skill at any time.",
    ],
  },
  {
    title: "8. No warranty and limited liability",
    body: [
      "Listings are provided as is. To the fullest extent the law allows, Catelog is not liable for any loss or damage that results from a listed skill or from a listing being changed or removed.",
    ],
  },
  {
    title: "Acceptance",
    body: ["By typing CONFIRM below, you state that you have read this notice to the end, that you understand it, and that you agree to it."],
  },
];

function DocsButton() {
  return (
    <Link
      href="/docs"
      className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background shadow-2xs transition-colors hover:bg-foreground/90 cursor-pointer"
    >
      <BookOpen className="size-3.5" />
      Read docs
    </Link>
  );
}

function LevelIcon({ level }: { level: SkillCheck["level"] }) {
  if (level === "pass") return <CircleCheck className="size-4 text-foreground" />;
  if (level === "fail") return <CircleX className="size-4 text-red-600 dark:text-red-400" />;
  return <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />;
}

function Pill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "bad" | "warn" }) {
  const cls = {
    neutral: "border-border bg-muted text-foreground",
    warn: "border-amber-500/30 bg-amber-500/15 text-foreground",
    bad: "border-red-500/30 bg-red-500/15 text-foreground",
  }[tone];
  return <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`}>{children}</span>;
}

function CheckRow({ check }: { check: SkillCheck }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 shrink-0">
        <LevelIcon level={check.level} />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-foreground">{check.label}</p>
          {check.level === "fail" && <Pill tone="bad">Must fix</Pill>}
          {check.level === "warn" && <Pill tone="warn">Heads up</Pill>}
        </div>
        <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">{check.message}</p>
      </div>
    </div>
  );
}

const worst = (checks: SkillCheck[]) => checks.some((c) => c.level === "fail");

/** Registration for agent skills (SKILL.md packages). */
export function RegisterSkillDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>("github");
  const [url, setUrl] = useState("");
  const [zip, setZip] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<SkillSource | null>(null);
  const [candidates, setCandidates] = useState<SkillCandidate[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);

  const [description, setDescription] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [licenseSel, setLicenseSel] = useState("");
  const [licenseOther, setLicenseOther] = useState("");
  const [logoColor, setLogoColor] = useState<string>(() => randomSkillLogoColor());

  const [readToEnd, setReadToEnd] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const register = useListingMutation(api.skills.register);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMode("github");
    setUrl("");
    setZip(null);
    setPhase("idle");
    setError(null);
    setSource(null);
    setCandidates([]);
    setTruncated(false);
    setPicked(null);
    setStep(0);
    setMaxStep(0);
    setDescription("");
    setCategories([]);
    setLicenseSel("");
    setLicenseOther("");
    setLogoColor(randomSkillLogoColor());
    setReadToEnd(false);
    setConfirm("");
  }, []);

  useEffect(() => {
    if (open) reset();
    return () => abortRef.current?.abort();
  }, [open, reset]);

  const trimmed = url.trim();
  const urlOk = GH_RE.test(trimmed);
  const inspecting = phase === "inspecting";
  const canInspect = mode === "github" ? urlOk : !!zip;

  const runInspect = async () => {
    if (!canInspect || inspecting) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPhase("inspecting");
    setError(null);
    setSource(null);
    setCandidates([]);
    setPicked(null);
    try {
      let res: Response;
      if (mode === "github") {
        res = await fetch("/api/skills/inspect", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url: trimmed }),
          signal: ctrl.signal,
        });
      } else {
        const form = new FormData();
        form.set("file", zip!);
        res = await fetch("/api/skills/inspect", { method: "POST", body: form, signal: ctrl.signal });
      }
      const data = (await res.json()) as InspectResponse;
      if (!data.ok) {
        setError(data.error);
        setPhase("idle");
        return;
      }
      setSource(data.source);
      setCandidates(data.candidates);
      setTruncated(data.truncated);
      // One skill in the source: select it. Several: let the developer choose.
      setPicked(data.candidates.length === 1 ? data.candidates[0].path : null);
      setPhase("done");
    } catch {
      if (ctrl.signal.aborted) return;
      setError("Couldn't complete the scan. Check your connection and try again.");
      setPhase("idle");
    }
  };

  const changeSource = () => {
    setPhase("idle");
    setSource(null);
    setCandidates([]);
    setPicked(null);
    setError(null);
    setStep(0);
    setMaxStep(0);
    setDescription("");
    setCategories([]);
    setLicenseSel("");
    setLicenseOther("");
  };

  const candidate = useMemo(() => candidates.find((c) => c.path === picked) ?? null, [candidates, picked]);

  // Pre-fill the details once per picked skill.
  const filledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!candidate || !source || filledFor.current === candidate.path + (source.type === "github" ? source.url : source.fileName)) return;
    filledFor.current = candidate.path + (source.type === "github" ? source.url : source.fileName);
    setDescription(candidate.frontmatter.description ?? "");
    const lic = candidate.frontmatter.license ?? (source.type === "github" ? source.repoLicense : null) ?? "";
    const known = SKILL_LICENSES.find((l) => l.toLowerCase() === lic.toLowerCase());
    if (known) {
      setLicenseSel(known);
      setLicenseOther("");
    } else if (lic) {
      setLicenseSel(OTHER);
      setLicenseOther(lic);
    } else {
      setLicenseSel("");
      setLicenseOther("");
    }
  }, [candidate, source]);

  const license = licenseSel === OTHER ? licenseOther.trim() : licenseSel;

  const toggleCategory = (id: string) =>
    setCategories((cur) => (cur.includes(id) ? cur.filter((c) => c !== id) : cur.length >= 3 ? cur : [...cur, id]));

  const descTrim = description.trim();
  const detailsProblem = !candidate
    ? "Choose a skill first."
    : descTrim.length < 10
      ? "Write a description of at least 10 characters."
      : descTrim.length > SKILL_DESCRIPTION_MAX
        ? `Keep the description under ${SKILL_DESCRIPTION_MAX} characters.`
        : categories.length < 1
          ? "Pick at least one category."
          : !license
            ? "Choose a license."
            : null;

  // Everything the checks step shows: the package checks plus the ones that depend on what was entered.
  const allChecks = useMemo<SkillCheck[]>(() => {
    if (!candidate || !source) return [];
    const out: SkillCheck[] = [...candidate.checks];
    out.push(
      license
        ? { id: "license", label: "License", level: "pass", message: `Published under ${license}.` }
        : { id: "license", label: "License", level: "fail", message: "Choose a license." },
    );
    if (source.type === "github") {
      out.push({ id: "source", label: "Public source", level: "pass", message: `${source.repoFullName} is a public repository.` });
      if (source.archived) {
        out.push({ id: "archived", label: "Maintenance", level: "warn", message: "The repository is archived, so the skill won't receive updates." });
      }
      if (source.repoLicense && license && source.repoLicense.toLowerCase() !== license.toLowerCase()) {
        out.push({
          id: "license-match",
          label: "License matches repository",
          level: "warn",
          message: `The repository is licensed ${source.repoLicense} but you chose ${license}. Make sure that is intended.`,
        });
      }
      if (!source.repoLicense && !candidate.frontmatter.license) {
        out.push({ id: "license-file", label: "License file", level: "warn", message: "No license was found in the repository or in SKILL.md." });
      }
    } else {
      out.push(
        source.packageUrl
          ? { id: "source", label: "Package stored", level: "pass", message: `${source.fileName} (${formatBytes(source.size)}) was uploaded.` }
          : { id: "source", label: "Package stored", level: "warn", message: "We couldn't store the ZIP right now. Only SKILL.md will be kept." },
      );
    }
    return out;
  }, [candidate, source, license]);

  const checksFail = worst(allChecks);
  const goodToPublish = !!candidate && !detailsProblem && !checksFail;

  const canContinue =
    step === 0 ? !!candidate?.valid : step === 1 ? !detailsProblem : step === 2 ? !checksFail : readToEnd && confirm.trim() === CONFIRM_WORD;

  const checkNotice = useCallback(() => {
    const el = noticeRef.current;
    if (!el || readToEnd) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 8) setReadToEnd(true);
  }, [readToEnd]);

  useEffect(() => {
    if (step === 3) checkNotice();
  }, [step, checkNotice]);

  const submit = async () => {
    if (!candidate || !source || submitting || !goodToPublish) return;
    setSubmitting(true);
    try {
      const path = candidate.folder;
      await register({
        name: candidate.frontmatter.name ?? "",
        description: descTrim,
        categories,
        license,
        version: candidate.frontmatter.version ?? (source.type === "github" ? source.commitSha : undefined),
        source:
          source.type === "github"
            ? {
                type: "github",
                repoUrl: source.url,
                repoFullName: source.repoFullName,
                branch: source.branch,
                path,
                commitSha: source.commitSha,
              }
            : { type: "zip", fileName: source.fileName, packageUrl: source.packageUrl ?? undefined, path },
        skillMd: candidate.content,
        compatibility: candidate.frontmatter.compatibility ?? undefined,
        allowedTools: candidate.frontmatter.allowedTools ?? undefined,
        fileCount: candidate.fileCount,
        sizeBytes: candidate.totalBytes,
        checks: allChecks,
        logoColor,
      });
      toast.success(`${candidate.frontmatter.name} is live and under review for ${SKILL_REVIEW_HOURS} hours.`);
      onOpenChange(false);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message.replace(/^[\s\S]*Uncaught Error:\s*/, "").split("\n")[0] : "Couldn't publish the skill.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const goNext = () => {
    if (step < 3) {
      setStep(step + 1);
      setMaxStep((m) => Math.max(m, step + 1));
    } else {
      void submit();
    }
  };

  const onPickZip = (f: File | null) => {
    setError(null);
    if (!f) return setZip(null);
    if (!/\.zip$/i.test(f.name)) return setError("Upload a .zip file.");
    if (f.size > SKILL_ZIP_MAX_BYTES) return setError(`That ZIP is over the ${SKILL_ZIP_MAX_BYTES / 1024 / 1024} MB limit.`);
    setZip(f);
  };

  const stepDone = (i: number) => i < step || (i === 0 && step === 0 && !!candidate?.valid);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(720px,90vh)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 font-sans sm:max-w-5xl"
      >
        <DialogTitle className="sr-only">Publish a skill</DialogTitle>
        <DialogDescription className="sr-only">
          Submit a SKILL.md package from GitHub or a ZIP so people can discover your skill.
        </DialogDescription>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)]">
          {/* Left rail */}
          <aside className="hidden min-h-0 flex-col border-r border-border bg-muted/40 p-6 md:flex">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">Publish skill</h2>

            <ol className="mt-6 space-y-1">
              {STEPS.map((s, i) => {
                const active = i === step;
                const done = stepDone(i);
                const reachable = i <= maxStep && !inspecting;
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

            <div className="mt-6 min-h-0 flex-1 space-y-4">
              {candidate && (
                <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-2xs">
                  <SkillLogo color={logoColor} className="h-12 w-auto shrink-0" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{candidate.frontmatter.name ?? "Unnamed skill"}</p>
                    <button
                      type="button"
                      onClick={() => setLogoColor(randomSkillLogoColor())}
                      className="cursor-pointer text-[11px] text-zinc-700 underline underline-offset-2 hover:text-foreground dark:text-zinc-300"
                    >
                      Shuffle logo colour
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <span className="text-sm font-medium text-foreground">How to publish?</span>
              <DocsButton />
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-foreground">Step {step + 1} of 4</p>
              <div className="h-1.5 overflow-hidden rounded-full bg-border">
                <div
                  className="h-full rounded-full bg-violet-500 transition-all duration-500"
                  style={{ width: step > 0 ? `${(step + 1) * 25}%` : candidate?.valid ? "25%" : inspecting ? "15%" : "8%" }}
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
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Close"
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-muted text-zinc-700 transition-colors hover:bg-border hover:text-foreground dark:text-zinc-300"
              >
                <X className="size-4" />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
              {/* Step 1: source */}
              {step === 0 && (
                <div className="space-y-6">
                  {phase !== "done" && (
                    <>
                      <div className="inline-flex rounded-lg border border-border bg-muted p-0.5 text-xs font-medium">
                        {(
                          [
                            ["github", "GitHub URL", FolderGit2],
                            ["zip", "Upload ZIP", FileArchive],
                          ] as const
                        ).map(([id, label, Icon]) => (
                          <button
                            key={id}
                            type="button"
                            disabled={inspecting}
                            onClick={() => {
                              setMode(id);
                              setError(null);
                            }}
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors ${
                              mode === id ? "bg-card text-foreground shadow-2xs" : "text-zinc-700 hover:text-foreground dark:text-zinc-300"
                            }`}
                          >
                            <Icon className="size-3.5" />
                            {label}
                          </button>
                        ))}
                      </div>

                      {mode === "github" ? (
                        <div className="space-y-2">
                          <label htmlFor="skill-url" className="text-sm font-medium text-foreground">
                            Repository or skill folder URL
                          </label>
                          <div className="flex gap-2">
                            <input
                              id="skill-url"
                              value={url}
                              disabled={inspecting}
                              onChange={(e) => {
                                setUrl(e.target.value);
                                setError(null);
                              }}
                              onKeyDown={(e) => e.key === "Enter" && runInspect()}
                              placeholder="https://github.com/owner/repo/tree/main/skills/my-skill"
                              spellCheck={false}
                              autoFocus
                              className="h-10 w-full rounded-lg border border-zinc-300 bg-background px-3 text-sm text-foreground shadow-2xs outline-none transition-all placeholder:text-zinc-500 focus:border-foreground focus:ring-2 focus:ring-foreground/10 disabled:opacity-60 dark:border-zinc-700 dark:placeholder:text-zinc-400"
                            />
                            <Button type="button" disabled={!canInspect || inspecting} onClick={runInspect} className="h-10 cursor-pointer gap-1.5 text-xs">
                              {inspecting ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch className="size-4" />}
                              {inspecting ? "Scanning…" : "Find skills"}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <input
                            ref={fileRef}
                            type="file"
                            accept=".zip,application/zip"
                            className="hidden"
                            onChange={(e) => onPickZip(e.target.files?.[0] ?? null)}
                          />
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => !inspecting && fileRef.current?.click()}
                            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !inspecting && fileRef.current?.click()}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (!inspecting) onPickZip(e.dataTransfer.files?.[0] ?? null);
                            }}
                            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-400 bg-card px-6 py-10 text-center transition-colors hover:bg-muted/60 dark:border-zinc-600"
                          >
                            <Upload className="size-6 text-zinc-700 dark:text-zinc-300" />
                            {zip ? (
                              <>
                                <p className="text-sm font-medium text-foreground">{zip.name}</p>
                                <p className="text-xs text-zinc-700 dark:text-zinc-300">{formatBytes(zip.size)} · click to choose another</p>
                              </>
                            ) : (
                              <>
                                <p className="text-sm font-medium text-foreground">Drop your skill ZIP here, or click to browse</p>
                                <p className="text-xs text-zinc-700 dark:text-zinc-300">
                                  Up to {SKILL_ZIP_MAX_BYTES / 1024 / 1024} MB. It must contain a SKILL.md.
                                </p>
                              </>
                            )}
                          </div>
                          <div className="flex justify-end">
                            <Button type="button" disabled={!zip || inspecting} onClick={runInspect} className="h-9 cursor-pointer gap-1.5 text-xs">
                              {inspecting ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch className="size-4" />}
                              {inspecting ? "Reading…" : "Find skills"}
                            </Button>
                          </div>
                        </div>
                      )}

                      {error && (
                        <p className="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                          <CircleX className="size-3.5 shrink-0" />
                          {error}
                        </p>
                      )}
                      {mode === "github" && trimmed && !urlOk && !error && (
                        <p className="text-xs text-zinc-700 dark:text-zinc-300">Use the full address, like https://github.com/owner/repository.</p>
                      )}

                      <div className="rounded-xl border border-border bg-card shadow-2xs">
                        <p className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wide text-zinc-700 dark:text-zinc-300">
                          What we check
                        </p>
                        <ul className="divide-y divide-border text-sm">
                          {[
                            ["SKILL.md", "We locate it automatically, in the folder you point to or anywhere in the repository."],
                            ["YAML frontmatter", "The block at the top of SKILL.md must be valid YAML."],
                            ["name and description", "Both are required. The name uses lowercase letters, numbers and hyphens."],
                          ].map(([title, body]) => (
                            <li key={title} className="flex items-start gap-3 px-4 py-3">
                              <span className="mt-0.5 flex size-4 items-center justify-center rounded-full border border-border">
                                <span className="size-1.5 rounded-full bg-muted-foreground/60" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-foreground">{title}</p>
                                <p className="text-xs text-zinc-700 dark:text-zinc-300">{body}</p>
                              </div>
                              <Pill>Required</Pill>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </>
                  )}

                  {phase === "done" && source && (
                    <div className="space-y-4">
                      <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-2xs">
                        {source.type === "github" ? (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={source.owner.avatar} alt="" className="size-10 shrink-0 rounded-lg border border-border" />
                            <div className="min-w-0 flex-1">
                              <a href={source.url} target="_blank" rel="noreferrer" className="truncate text-sm font-semibold text-foreground hover:underline">
                                {source.repoFullName}
                              </a>
                              <p className="mt-0.5 line-clamp-2 text-xs text-zinc-700 dark:text-zinc-300">
                                {source.repoDescription || "This repository has no description."}
                              </p>
                            </div>
                          </>
                        ) : (
                          <>
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border">
                              <FileArchive className="size-5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-foreground">{source.fileName}</p>
                              <p className="mt-0.5 text-xs text-zinc-700 dark:text-zinc-300">{formatBytes(source.size)}</p>
                            </div>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={changeSource}
                          className="shrink-0 cursor-pointer rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted"
                        >
                          Change
                        </button>
                      </div>

                      <div>
                        <p className="mb-2 text-sm font-medium text-foreground">
                          {candidates.length === 1 ? "Found 1 skill" : `Found ${candidates.length}${truncated ? "+" : ""} skills. Choose the one to publish.`}
                        </p>
                        <div role="radiogroup" className="space-y-2">
                          {candidates.map((c) => {
                            const sel = c.path === picked;
                            const fails = c.checks.filter((k) => k.level === "fail");
                            return (
                              <div
                                key={c.path}
                                role="radio"
                                aria-checked={sel}
                                tabIndex={0}
                                onClick={() => setPicked(c.path)}
                                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setPicked(c.path)}
                                className={`cursor-pointer rounded-xl border bg-card p-4 shadow-2xs transition-colors ${
                                  sel ? "border-violet-500 ring-2 ring-violet-500/20" : "border-border hover:bg-muted/40"
                                }`}
                              >
                                <div className="flex items-start gap-3">
                                  <span
                                    className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${
                                      sel ? "border-violet-500 bg-violet-500" : "border-zinc-400"
                                    }`}
                                  >
                                    {sel && <span className="size-1.5 rounded-full bg-white" />}
                                  </span>
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <p className="text-sm font-semibold text-foreground">{c.frontmatter.name ?? "Unnamed skill"}</p>
                                      {c.valid ? <Pill>Valid</Pill> : <Pill tone="bad">Needs fixes</Pill>}
                                    </div>
                                    <p className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">{c.path}</p>
                                    {c.frontmatter.description && (
                                      <p className="line-clamp-2 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">{c.frontmatter.description}</p>
                                    )}
                                    {fails.length > 0 && (
                                      <ul className="mt-2 space-y-1 rounded-lg border border-border bg-muted/50 p-2.5 text-[11px]">
                                        {fails.map((k) => (
                                          <li key={k.id} className="flex gap-2">
                                            <span className="shrink-0 font-semibold text-foreground">{k.label}</span>
                                            <span className="text-foreground">{k.message}</span>
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {truncated && (
                          <p className="mt-2 text-xs text-zinc-700 dark:text-zinc-300">
                            Showing the first 30. Paste the URL of a specific skill folder to narrow it down.
                          </p>
                        )}
                        {candidate && !candidate.valid && (
                          <p className="mt-3 text-xs text-zinc-800 dark:text-zinc-200">
                            Fix the problems in your SKILL.md, then{" "}
                            <button type="button" onClick={changeSource} className="cursor-pointer font-medium text-foreground underline underline-offset-2">
                              scan again
                            </button>
                            .
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: details */}
              {step === 1 && candidate && (
                <div className="space-y-6">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-foreground">Name</label>
                      <div className="flex h-10 items-center rounded-lg border border-border bg-muted px-3 font-mono text-sm text-foreground">
                        {candidate.frontmatter.name}
                      </div>
                      <p className="text-[11px] text-zinc-700 dark:text-zinc-300">Read from SKILL.md. Edit it in your source to change it.</p>
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="skill-license" className="text-sm font-medium text-foreground">
                        License
                      </label>
                      <select
                        id="skill-license"
                        value={licenseSel}
                        onChange={(e) => setLicenseSel(e.target.value)}
                        className="h-10 w-full cursor-pointer rounded-lg border border-zinc-300 bg-background px-3 text-sm text-foreground shadow-2xs outline-none focus:border-foreground focus:ring-2 focus:ring-foreground/10 dark:border-zinc-700"
                      >
                        <option value="">Choose a license…</option>
                        {SKILL_LICENSES.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                        <option value={OTHER}>Other…</option>
                      </select>
                      {licenseSel === OTHER && (
                        <input
                          value={licenseOther}
                          onChange={(e) => setLicenseOther(e.target.value.slice(0, 80))}
                          placeholder="License name or SPDX id"
                          className="h-10 w-full rounded-lg border border-zinc-300 bg-background px-3 text-sm text-foreground shadow-2xs outline-none placeholder:text-zinc-500 focus:border-foreground focus:ring-2 focus:ring-foreground/10 dark:border-zinc-700"
                        />
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="skill-desc" className="text-sm font-medium text-foreground">
                        Description
                      </label>
                      <span className="text-[11px] text-zinc-700 dark:text-zinc-300">
                        {descTrim.length}/{SKILL_DESCRIPTION_MAX}
                      </span>
                    </div>
                    <textarea
                      id="skill-desc"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={4}
                      className="w-full resize-y rounded-lg border border-zinc-300 bg-background px-3 py-2 text-sm leading-relaxed text-foreground shadow-2xs outline-none placeholder:text-zinc-500 focus:border-foreground focus:ring-2 focus:ring-foreground/10 dark:border-zinc-700"
                    />
                    <p className="text-[11px] text-zinc-700 dark:text-zinc-300">Filled from SKILL.md. This is what people read in the marketplace.</p>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium text-foreground">Category</p>
                      <span className="text-[11px] text-zinc-700 dark:text-zinc-300">Pick 1 to 3 · {categories.length}/3</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {SKILL_CATEGORIES.map((c) => {
                        const on = categories.includes(c.id);
                        const locked = !on && categories.length >= 3;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            aria-pressed={on}
                            disabled={locked}
                            onClick={() => toggleCategory(c.id)}
                            className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                              on ? "border-violet-500 bg-violet-500 text-white" : "border-border bg-card text-foreground hover:bg-muted"
                            }`}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Step 3: quality and compatibility */}
              {step === 2 && candidate && (
                <div className="space-y-5">
                  <div className="divide-y divide-border rounded-xl border border-border bg-card shadow-2xs">
                    {allChecks.map((c) => (
                      <CheckRow key={c.id} check={c} />
                    ))}
                  </div>
                  <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/50 p-4">
                    <FileCheck2 className="mt-0.5 size-4 shrink-0 text-foreground" />
                    <div className="space-y-1 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                      <p className="text-sm font-medium text-foreground">What happens after you publish</p>
                      <p>
                        Your skill goes live immediately and stays under Catelog review for {SKILL_REVIEW_HOURS} hours. We re-check quality, compatibility, safety and
                        licensing by hand and with automation. If something is wrong we&apos;ll hide or remove it; otherwise it becomes fully published.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 4: legal */}
              {step === 3 && (
                <div className="flex h-full min-h-[420px] min-w-0 flex-col gap-5">
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
                    <div
                      ref={noticeRef}
                      onScroll={checkNotice}
                      tabIndex={0}
                      aria-label="Legal notice"
                      className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm leading-relaxed text-foreground outline-none"
                    >
                      {NOTICE.map((s) => (
                        <section key={s.title} className="space-y-1.5">
                          <h3 className="text-sm font-semibold text-foreground">{s.title}</h3>
                          {s.body.map((p, i) => (
                            <p key={i} className="text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                              {p}
                            </p>
                          ))}
                        </section>
                      ))}
                    </div>
                    {!readToEnd && (
                      <button
                        type="button"
                        onClick={() => noticeRef.current?.scrollTo({ top: noticeRef.current.scrollHeight, behavior: "smooth" })}
                        className="flex cursor-pointer items-center justify-center gap-1.5 border-t border-border bg-muted/60 py-2 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        <ArrowDown className="size-3.5" />
                        Scroll to the end to continue
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="skill-confirm" className="text-sm font-medium text-foreground">
                      Type {CONFIRM_WORD} to accept
                    </label>
                    <input
                      id="skill-confirm"
                      value={confirm}
                      disabled={!readToEnd}
                      onChange={(e) => setConfirm(e.target.value)}
                      placeholder={readToEnd ? CONFIRM_WORD : "Read the notice to the end first"}
                      spellCheck={false}
                      autoComplete="off"
                      className="h-10 w-full rounded-lg border border-zinc-300 bg-background px-3 font-mono text-sm text-foreground shadow-2xs outline-none placeholder:text-zinc-500 focus:border-foreground focus:ring-2 focus:ring-foreground/10 disabled:opacity-60 dark:border-zinc-700"
                    />
                  </div>
                </div>
              )}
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
                {step === 1 && detailsProblem && (
                  <span className="hidden text-[11px] font-medium text-zinc-800 dark:text-zinc-200 sm:inline">{detailsProblem}</span>
                )}
                {step === 2 && checksFail && (
                  <span className="hidden text-[11px] font-medium text-zinc-800 dark:text-zinc-200 sm:inline">Fix the failing checks to continue.</span>
                )}
                <Button type="button" size="sm" disabled={!canContinue || submitting || inspecting} onClick={goNext} className="cursor-pointer gap-1.5">
                  {step === 3 ? (submitting ? "Publishing…" : "Accept and publish") : "Continue"}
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
