"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Check, Circle, ExternalLink, Layers, ListChecks, ListTodo, Star, Wrench, X } from "lucide-react";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { DotmSquare1 } from "@/components/ui/dotm-square-1";
import { selectionMessage } from "@/chef/tools/selection";
import { AgentLogo } from "./agent-logo";
import { ModelLogos } from "./agent-card";
import { openRun } from "./runs/run-store";
import { ChefMarkdown } from "./chef-markdown";
import { useTraceOpen } from "./trace-state";
import { ModeBadge } from "./chef-mode-badge";
import { PipelineChip, PipelinePicker, type PipePickStep } from "./chef-pipeline-blocks";
import type { Mode } from "@/chef/mode";

/** Small light-grey dot matrix, used instead of a spinner while the chef works. */
export function ThinkingMatrix() {
  return (
    <DotmSquare1
      size={14}
      dotSize={2}
      speed={1.8}
      color="#c4c4c4"
      opacityPeak={0.75}
    />
  );
}

export type PickAgent = {
  slug: string;
  name: string;
  logoUrl?: string;
  ratingAvg: number;
  ratingCount: number;
  models: { id: string; provider?: string }[];
  /** "self_hosted": the user installs and runs it; Catelog never runs it. */
  hosting?: "marketplace" | "self_hosted";
};

export type PickSkill = {
  slug: string;
  name: string;
  description: string;
  categories: string[];
  ratingAvg: number;
  ratingCount: number;
  repo: string | null;
  license: string;
};

export type ToolStatus = "queued" | "running" | "done" | "error" | "stopped";

/** Everything the agent shows under a user message, in the order it happened. */
export type Block =
  | { kind: "reasoning"; id: string; text: string; done: boolean; durationMs?: number }
  | {
      kind: "tool";
      id: string;
      step: number;
      name: string;
      args: unknown;
      status: ToolStatus;
      output?: string;
      /** 1 on the first try, 2 on the retry (0 while queued). */
      attempt?: number;
      maxAttempts?: number;
      /** Server-measured total time (all attempts), once finished. */
      durationMs?: number;
      /** Each attempt with its own time and outcome. */
      attempts?: { attempt: number; ms: number; outcome: string }[];
      /** Browser clock when the tool started running (live timer only; not saved). */
      startedAt?: number;
    }
  | {
      kind: "agents";
      id: string;
      step: number;
      needsChoice: boolean;
      preselect?: string;
      /** What this search was for; the heading of its section when several searches share one picker. */
      label?: string;
      agents: PickAgent[];
      /** Set by ChefBlocks when several searches are merged into one picker (not sent by the server). */
      groups?: { label?: string; agents: PickAgent[] }[];
    }
  | { kind: "skills"; id: string; step: number; skills: PickSkill[] }
  | { kind: "runs"; id: string; step: number; runs: RunRow[] }
  /** Chef changed mode on this message (sent only on a change). */
  | { kind: "mode"; id: string; mode: Mode; from: Mode }
  /** pipeline_find_agents: one picker row per stage. */
  | { kind: "pipeline_pick"; id: string; step: number; steps: PipePickStep[] }
  /** The chat's pipeline (one per pipeline per message; the panel on the right shows it in full). */
  | { kind: "pipeline"; id: string; step: number; pipelineId: string; runReady?: boolean };

type ToolB = Extract<Block, { kind: "tool" }>;

export type RunRow = {
  id: string;
  agentName: string;
  logoUrl: string | null;
  status: string;
  createdAt: number;
  durationMs: number | null;
  chargedCredits: number | null;
};

const fmtSecs = (ms: number) => `${Math.max(1, Math.round(ms / 1000))}s`;

// ─── reasoning ───

/** "Thought for 5s": the model's reasoning summary, open while it streams and folded away when done. */
function ReasoningBlock({ b }: { b: Extract<Block, { kind: "reasoning" }> }) {
  // open while it streams and folded away when done, unless the user opened or closed it themselves
  const [open, setOpen, touched] = useTraceOpen(`reasoning:${b.id}`, true);
  useEffect(() => {
    if (!b.done || touched) return;
    const t = setTimeout(() => setOpen(false), 700);
    return () => clearTimeout(t);
  }, [b.done, touched, setOpen]);

  return (
    <Trace>
      <TraceCollapsible open={open} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger>
          <TraceLine status={b.done ? undefined : "running"}>
            {!b.done && (
              <TraceIcon>
                <ThinkingMatrix />
              </TraceIcon>
            )}
            <TraceTitle>
              {b.done ? `Thought for ${fmtSecs(b.durationMs ?? 0)}` : "Thinking…"}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <ChefMarkdown compact>{b.text}</ChefMarkdown>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

// ─── tools ───

function prettyArgs(args: unknown): string {
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return String(args);
  }
}

const TOOL_LABELS: Record<
  string,
  { queued: string; running: string; done: (a: Record<string, unknown>) => string; failed: string }
> = {
  find_agents: {
    queued: "Search agents",
    running: "Searching agents…",
    done: (a) =>
      a.mode === "name"
        ? `Looked up agent “${String(a.query ?? "").slice(0, 40)}”`
        : `Searched agents for “${String(a.query ?? "").slice(0, 40)}”`,
    failed: "Failed to search agents",
  },
  find_skills: {
    queued: "Search skills",
    running: "Searching skills…",
    done: (a) => `Searched skills for “${String(a.query ?? "").slice(0, 40)}”`,
    failed: "Failed to search skills",
  },
  get_agent_details: {
    queued: "Read agent details",
    running: "Reading agent details…",
    done: (a) => {
      const names = Array.isArray(a.names) ? a.names.map(String) : [];
      return names.length ? `Read details of ${names.map((n) => `“${n.slice(0, 30)}”`).join(", ")}` : "Read agent details";
    },
    failed: "Failed to read agent details",
  },
  get_run_results: {
    queued: "Read the run results",
    running: "Reading the run results…",
    done: () => "Read the run results",
    failed: "Failed to read the run results",
  },
  list_my_runs: {
    queued: "Load your runs",
    running: "Loading your runs…",
    done: () => "Loaded your runs",
    failed: "Failed to load your runs",
  },
  load_skill: {
    queued: "Load a skill",
    running: "Loading a skill…",
    done: (a) => `Skill (${String(a.name ?? "")}) activated`,
    failed: "Failed to load the skill",
  },
  pipeline_find_agents: {
    queued: "Search agents for each step",
    running: "Searching agents for each step…",
    done: (a) => {
      const n = Array.isArray(a.steps) ? a.steps.length : 0;
      return n ? `Searched agents for ${n} step${n === 1 ? "" : "s"}` : "Searched agents for the steps";
    },
    failed: "Failed to search agents for the steps",
  },
  pipeline_edit: { queued: "Update the pipeline", running: "Updating the pipeline…", done: () => "Updated the pipeline", failed: "Failed to update the pipeline" },
  pipeline_set_inputs: { queued: "Fill in the inputs", running: "Filling in the inputs…", done: () => "Filled in the inputs", failed: "Failed to fill in the inputs" },
  pipeline_run: { queued: "Prepare the Run button", running: "Checking the pipeline…", done: () => "Put the Run button up", failed: "Failed to prepare the run" },
  pipeline_stop: { queued: "Stop the pipeline", running: "Stopping the pipeline…", done: () => "Stopped the pipeline", failed: "Failed to stop the pipeline" },
  pipeline_results: { queued: "Read the pipeline results", running: "Reading the pipeline results…", done: () => "Read the pipeline results", failed: "Failed to read the results" },
  propose_run: {
    queued: "Prepare the approval card",
    running: "Preparing the approval card…",
    done: () => "Showed the approval card",
    failed: "Failed to prepare the run",
  },
};

function toolTitle(b: ToolB): string {
  const label = TOOL_LABELS[b.name];
  const args = (b.args ?? {}) as Record<string, unknown>;
  switch (b.status) {
    case "queued":
      return label?.queued ?? `Run ${b.name}`;
    case "running":
      return label?.running ?? `Running ${b.name}…`;
    case "error":
      return label?.failed ?? `Failed to run ${b.name}`;
    case "stopped":
      return `${label?.queued ?? b.name}: stopped`;
    default:
      return label?.done(args) ?? `Ran ${b.name}`;
  }
}

/** "Retry (2/2)" while the second attempt runs, and on a result that needed it. */
function retryLabel(b: ToolB): string | null {
  return b.attempt && b.maxAttempts && b.attempt > 1 ? `Retry (${b.attempt}/${b.maxAttempts})` : null;
}


// ─── task queue ───

/**
 * The to-do list of a turn that needs several tools: "N to do" (waiting and running) and "N completed", each a
 * collapsible Trace section. Open state is kept in the trace store, so the user's toggle wins.
 */
function TaskQueue({ tools, reasoning }: { tools: ToolB[]; reasoning: Extract<Block, { kind: "reasoning" }>[] }) {
  const todo = tools.filter((t) => t.status === "queued" || t.status === "running");
  const finished = tools.filter((t) => t.status !== "queued" && t.status !== "running");
  const [todoOpen, setTodoOpen] = useTraceOpen("queue:todo", true);
  const [doneOpen, setDoneOpen] = useTraceOpen("queue:done", true);
  return (
    <div className="flex flex-col gap-1.5">
      {reasoning.map((r) => (
        <ReasoningBlock key={r.id} b={r} />
      ))}
      {todo.length > 0 && (
        <Trace>
          <TraceCollapsible open={todoOpen} onOpenChange={setTodoOpen}>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceIcon>
                  <ListTodo />
                </TraceIcon>
                <TraceTitle>{todo.length} to do</TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <Trace>
                {todo.map((b) => (
                  <ToolItem key={b.id} b={b} />
                ))}
              </Trace>
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      )}
      {finished.length > 0 && (
        <Trace>
          <TraceCollapsible open={doneOpen} onOpenChange={setDoneOpen}>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceIcon>
                  <ListChecks />
                </TraceIcon>
                <TraceTitle>{finished.length} completed</TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <Trace>
                {finished.map((b) => (
                  <ToolItem key={b.id} b={b} />
                ))}
              </Trace>
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      )}
    </div>
  );
}

// ─── my runs table ───

const RUN_STATUS: Record<string, { label: string; cls: string }> = {
  succeeded: { label: "Done", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  failed: { label: "Failed", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  cancelled: { label: "Cancelled", cls: "bg-muted text-muted-foreground" },
  running: { label: "Running", cls: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300" },
  queued: { label: "Queued", cls: "bg-muted text-muted-foreground" },
};
const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const fmtDur = (ms: number | null) => {
  if (ms === null) return "-";
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

/** The user's runs as a table; Open shows the run (and its output) in the side sheet. */
function RunsTable({ b }: { b: Extract<Block, { kind: "runs" }> }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="w-full overflow-x-auto rounded-lg border border-border bg-background"
    >
      <table className="w-full min-w-[520px] text-left text-xs">
        <thead>
          <tr className="border-b border-border text-[11px] text-muted-foreground">
            <th className="px-3 py-2 font-medium">Agent</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Date</th>
            <th className="px-3 py-2 font-medium">Time</th>
            <th className="px-3 py-2 font-medium">Cost</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {b.runs.map((r) => {
            const st = RUN_STATUS[r.status] ?? { label: r.status, cls: "bg-muted text-muted-foreground" };
            return (
              <tr key={r.id} className="border-b border-border/60 last:border-0">
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2">
                    <AgentLogo name={r.agentName} logoUrl={r.logoUrl ?? undefined} className="size-6 shrink-0 text-[10px]" />
                    <span className="truncate font-medium text-foreground">{r.agentName}</span>
                  </span>
                </td>
                <td className="px-3 py-2">
                  <span className={`rounded-full px-1.5 py-px text-[10px] font-medium ${st.cls}`}>{st.label}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">{fmtDate(r.createdAt)}</td>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">{fmtDur(r.durationMs)}</td>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">
                  {r.chargedCredits !== null ? `${r.chargedCredits} cr` : "-"}
                </td>
                <td className="px-3 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => openRun(r.id)}
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-border px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    {r.status === "succeeded" ? "View output" : "Open"} <ExternalLink className="size-3" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </motion.div>
  );
}

/** Live seconds since `startedAt`, ticking while `active`; never restarts because the start comes from the block. */
function useLiveMs(startedAt: number | undefined, active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [active]);
  return startedAt ? Math.max(0, now - startedAt) : 0;
}

const secs = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);

/** The input, every attempt, and the result (or error) of a finished tool, as code blocks. */
function ToolDetails({ b }: { b: ToolB }) {
  return (
    <>
      <CodeBlock size="sm" className="border-0 bg-muted/60 dark:bg-muted/40">
        <CodeBlockHeader>
          <CodeBlockTitle>Input</CodeBlockTitle>
        </CodeBlockHeader>
        <CodeBlockContent wrap className="max-h-44 overflow-y-auto">{prettyArgs(b.args)}</CodeBlockContent>
      </CodeBlock>
      {b.attempts && b.attempts.length > 1 && (
        <CodeBlock size="sm" className="border-0 bg-muted/60 dark:bg-muted/40">
          <CodeBlockHeader>
            <CodeBlockTitle>Attempts</CodeBlockTitle>
          </CodeBlockHeader>
          <CodeBlockContent wrap className="max-h-44 overflow-y-auto">
            {b.attempts.map((a) => `#${a.attempt}  ${secs(a.ms)}  ${a.outcome}`).join("\n")}
          </CodeBlockContent>
        </CodeBlock>
      )}
      {b.output && (
        <CodeBlock
          size="sm"
          variant={b.status === "error" ? "destructive" : "default"}
          className="border-0 bg-muted/60 dark:bg-muted/40"
        >
          <CodeBlockHeader>
            <CodeBlockTitle>{b.status === "error" ? "Error" : "Result"}</CodeBlockTitle>
          </CodeBlockHeader>
          <CodeBlockContent wrap className="max-h-44 overflow-y-auto">{b.output}</CodeBlockContent>
        </CodeBlock>
      )}
    </>
  );
}

/** One tool inside a run: ✓ / ✗ / live, its own time and Retry (2/2); a finished one opens to its details. */
function ToolItem({ b }: { b: ToolB }) {
  const live = b.status === "running" || b.status === "queued";
  const elapsed = useLiveMs(b.startedAt, b.status === "running");
  const retry = retryLabel(b);
  const time = live ? (b.status === "running" ? secs(elapsed) : "queued") : b.durationMs !== undefined ? secs(b.durationMs) : null;
  const failed = b.status === "error";
  const [open, setOpen] = useTraceOpen(`tool:${b.id}`, failed);
  const line = (
    <TraceLine status={b.status === "running" ? "running" : b.status === "queued" ? "pending" : failed ? "error" : b.status === "stopped" ? "pending" : undefined}>
      <TraceIcon>
        {b.status === "running" ? <ThinkingMatrix /> : b.status === "queued" ? <Circle /> : failed || b.status === "stopped" ? <X /> : <Check />}
      </TraceIcon>
      <TraceTitle>{toolTitle(b)}</TraceTitle>
      {(time || retry) && <TraceDescription>{[retry, time].filter(Boolean).join(" · ")}</TraceDescription>}
    </TraceLine>
  );
  if (live || b.status === "stopped") return line;
  return (
    <TraceCollapsible open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-2">
        <ToolDetails b={b} />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

const summary = (tools: ToolB[]) => {
  const live = tools.filter((t) => t.status === "running" || t.status === "queued").length;
  const failed = tools.filter((t) => t.status === "error").length;
  const stopped = tools.filter((t) => t.status === "stopped").length;
  const n = tools.length;
  if (live) return `Running ${n} tool${n === 1 ? "" : "s"}… ${n - live}/${n} done`;
  return `Ran ${n} tool${n === 1 ? "" : "s"}${failed ? `, ${failed} failed` : ""}${stopped ? `, ${stopped} stopped` : ""}`;
};

/** One model step of a run: its thinking and the tools it called, collapsible, with its open state kept in the store. */
function StepSuite({
  step,
  count,
  live,
  failedCount,
  slowest,
  children,
}: {
  step: number;
  count: number;
  live: boolean;
  failedCount: number;
  slowest: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useTraceOpen(`suite:${step}`, true);
  return (
    <TraceCollapsible open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={live ? "running" : failedCount ? "error" : undefined}>
          <TraceIcon>
            <Layers />
          </TraceIcon>
          <TraceTitle>
            Step {step + 1}, {count} tool{count === 1 ? "" : "s"}
            {failedCount ? `, ${failedCount} failed` : ""}
          </TraceTitle>
          {!live && slowest > 0 && <TraceDescription>{secs(slowest)}</TraceDescription>}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>{children}</TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/**
 * The agent's tool work for one answer, live from the SSE tool events: a collapsible run ("Ran 4 tools, 1 failed"),
 * a collapsible suite per model step (its thinking + the tools that step called, run in parallel), and each tool with
 * ✓/✗, its own server-measured time, Retry (2/2), and its input / attempts / result when opened.
 */
function ToolRun({ tools, reasoning }: { tools: ToolB[]; reasoning: Extract<Block, { kind: "reasoning" }>[] }) {
  const live = tools.some((t) => t.status === "running" || t.status === "queued");
  const failed = tools.some((t) => t.status === "error");
  const steps = [...new Set(tools.map((t) => t.step))].sort((x, y) => x - y);
  const total = tools.reduce((m, t) => m + (t.durationMs ?? 0), 0);
  const [open, setOpen] = useTraceOpen("tool-run", true);
  return (
    <Trace>
      <TraceCollapsible open={open} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger>
          <TraceLine status={live ? "running" : failed ? "error" : undefined}>
            <TraceIcon>{live ? <ThinkingMatrix /> : <Wrench />}</TraceIcon>
            <TraceTitle>{summary(tools)}</TraceTitle>
            {!live && total > 0 && <TraceDescription>{secs(total)} total</TraceDescription>}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {steps.map((step) => {
              const items = tools.filter((t) => t.step === step);
              const thought = reasoning.find((r) => Number(r.id.slice(1)) === step);
              const stepLive = items.some((t) => t.status === "running" || t.status === "queued");
              const stepFailed = items.filter((t) => t.status === "error").length;
              const body = (
                <Trace>
                  {thought && <ReasoningBlock b={thought} />}
                  {items.map((b) => (
                    <ToolItem key={b.id} b={b} />
                  ))}
                </Trace>
              );
              // a single step needs no suite level
              if (steps.length === 1) return <div key={step}>{body}</div>;
              const slowest = Math.max(0, ...items.map((t) => t.durationMs ?? 0));
              return (
                <StepSuite key={step} step={step} count={items.length} live={stepLive} failedCount={stepFailed} slowest={slowest}>
                  {body}
                </StepSuite>
              );
            })}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

// ─── agent picker ───

function AgentOption({
  a,
  selected,
  locked,
  onPick,
}: {
  a: PickAgent;
  selected: boolean;
  locked: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={locked && !selected}
      onClick={onPick}
      className={`flex w-[calc((100%-1rem)/3)] min-w-[220px] shrink-0 snap-start flex-col justify-between gap-2.5 rounded-lg border p-2.5 text-left transition-all ${
        selected
          ? "border-foreground/70 bg-neutral-50 shadow-xs ring-1 ring-foreground/20 dark:bg-neutral-950/60"
          : "border-border/70 bg-neutral-50/50 hover:border-foreground/30 dark:border-neutral-800/80 dark:bg-neutral-950/40"
      } ${locked && !selected ? "opacity-40" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <AgentLogo name={a.name} logoUrl={a.logoUrl} className="size-7 shrink-0 text-xs" />
          <span className="truncate text-xs font-medium tracking-tight text-foreground">{a.name}</span>
          {a.hosting === "self_hosted" && (
            <span className="shrink-0 rounded border border-border px-1 py-px text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
              Self-hosted
            </span>
          )}
        </div>
        <span
          className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${
            selected ? "border-foreground bg-foreground text-background" : "border-border"
          }`}
        >
          {selected && <Check className="size-3" strokeWidth={3} />}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-xs tabular-nums text-foreground">
          <Star className="size-3.5 fill-amber-400 text-amber-400" strokeWidth={1.5} />
          {a.ratingAvg.toFixed(1)}
          <span className="text-muted-foreground">
            ({a.ratingCount} review{a.ratingCount === 1 ? "" : "s"})
          </span>
        </span>
        <ModelLogos models={a.models} />
      </div>
    </button>
  );
}

/** Pick one agent, then confirm: confirming sends "Selected agent: "<name>"" as the user's next message. */
function AgentPicker({
  b,
  onConfirm,
}: {
  b: Extract<Block, { kind: "agents" }>;
  onConfirm: (message: string) => void;
}) {
  const [slug, setSlug] = useState<string | null>(b.preselect ?? null);
  const [locked, setLocked] = useState(false);
  const chosen = b.agents.find((a) => a.slug === slug); // b.agents is the merged, de-duplicated list

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="flex w-full flex-col gap-2.5"
    >
      {/* one row per search that scrolls sideways when there are more agents than fit; several searches share this one picker */}
      <div role="radiogroup" aria-label="Choose an agent" className="flex flex-col gap-2.5">
        {(b.groups ?? [{ label: undefined, agents: b.agents }]).map((g, gi) => (
          <div key={`${gi}-${g.label ?? ""}`} className="flex flex-col gap-1.5">
            {b.groups && g.label && (
              <span className="px-1 text-[11px] font-medium capitalize text-muted-foreground">{g.label}</span>
            )}
            <div className="scrollbar-thin -mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-2">
              {g.agents.map((a) => (
                <AgentOption key={a.slug} a={a} selected={a.slug === slug} locked={locked} onPick={() => !locked && setSlug(a.slug)} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-end gap-2">
        {!locked && (
          <span className="text-[11px] text-muted-foreground">
            {chosen ? chosen.name : "Pick an agent"}
          </span>
        )}
        <button
          type="button"
          disabled={!chosen || locked}
          onClick={() => {
            if (!chosen) return;
            setLocked(true);
            onConfirm(selectionMessage(chosen.name));
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
        >
          {locked ? (
            <>
              <Check className="size-3.5" /> Selected
            </>
          ) : (
            "Confirm"
          )}
        </button>
      </div>
    </motion.div>
  );
}

/** Skill results: free SKILL.md packages the user installs themselves, so there is nothing to pick or run, only Open. */
function SkillCards({ b }: { b: Extract<Block, { kind: "skills" }> }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="scrollbar-thin -mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-2"
    >
      {b.skills.map((k) => (
        <a
          key={k.slug}
          href={`/space/marketplace/skills/${k.slug}`}
          target="_blank"
          rel="noreferrer"
          className="flex w-[calc((100%-1rem)/3)] min-w-[220px] shrink-0 snap-start flex-col justify-between gap-2 rounded-lg border border-border/70 bg-neutral-50/50 p-2.5 text-left transition-all hover:border-foreground/30 dark:border-neutral-800/80 dark:bg-neutral-950/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium tracking-tight text-foreground">{k.name}</span>
            <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
          </div>
          <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">{k.description}</p>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-xs tabular-nums text-foreground">
              <Star className="size-3.5 fill-amber-400 text-amber-400" strokeWidth={1.5} />
              {k.ratingCount > 0 ? k.ratingAvg.toFixed(1) : "–"}
              <span className="text-muted-foreground">({k.ratingCount})</span>
            </span>
            <span className="truncate rounded border border-border px-1 py-px text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
              {k.categories[0] ?? "skill"}
            </span>
          </div>
        </a>
      ))}
    </motion.div>
  );
}

/**
 * Several searches in one turn ("research, lead and outreach agents") share ONE picker: the agents are
 * de-duplicated across searches and each search keeps its own section.
 */
function mergeAgentBlocks(blocks: Block[]): Block[] {
  type A = Extract<Block, { kind: "agents" }>;
  const agentBlocks = blocks.filter((b): b is A => b.kind === "agents");
  if (agentBlocks.length < 2) return blocks;
  const seen = new Set<string>();
  const groups: { label?: string; agents: PickAgent[] }[] = [];
  for (const ab of [...agentBlocks].sort((x, y) => x.step - y.step)) {
    const fresh = ab.agents.filter((a) => !seen.has(a.slug));
    fresh.forEach((a) => seen.add(a.slug));
    if (fresh.length) groups.push({ label: ab.label, agents: fresh });
  }
  const first = agentBlocks[0];
  const merged: A = {
    ...first,
    needsChoice: seen.size > 1,
    agents: groups.flatMap((g) => g.agents),
    groups: groups.length > 1 ? groups : undefined,
  };
  let placed = false;
  return blocks.flatMap((b): Block[] => (b.kind !== "agents" ? [b] : placed ? [] : ((placed = true), [merged])));
}

/** Reasoning, the tool run and the agent picker / runs table for one user message. */
export function ChefBlocks({
  blocks,
  onConfirm,
  part = "all",
}: {
  blocks: Block[];
  onConfirm: (message: string) => void;
  /** "process" = thinking + tools (lives inside "Processed in N steps"); "content" = the picker / runs table. */
  part?: "all" | "process" | "content";
}) {
  // Within one step the thinking always sits above the tool and the picker, whichever arrived first
  // the mode badge comes first: it says how the whole turn was understood
  const rank = (b: Block) => (b.kind === "mode" ? -1 : b.kind === "reasoning" ? 0 : b.kind === "tool" ? 1 : 2);
  const stepOf = (b: Block) => (b.kind === "mode" ? -1 : b.kind === "reasoning" ? Number(b.id.slice(1)) || 0 : b.step);
  const ordered = mergeAgentBlocks(blocks)
    .map((b, i) => ({ b, i }))
    .sort((x, y) => stepOf(x.b) - stepOf(y.b) || rank(x.b) - rank(y.b) || x.i - y.i)
    .map((x) => x.b)
    .filter((b) => {
      const proc = b.kind === "reasoning" || b.kind === "tool";
      return part === "all" || (part === "process" ? proc : !proc);
    });
  if (!ordered.length) return null;
  const tools = ordered.filter((b): b is ToolB => b.kind === "tool");
  const toolSteps = new Set(tools.map((t) => t.step));
  const reasoning = ordered.filter((b): b is Extract<Block, { kind: "reasoning" }> => b.kind === "reasoning");
  // thinking of a step that called tools lives inside that step of the run
  const inRun = (b: Block) => b.kind === "reasoning" && toolSteps.has(stepOf(b));
  let runPlaced = false;

  return (
    <div className="flex flex-col gap-2.5 px-1">
      {ordered.map((b) => {
        if (b.kind === "tool" || inRun(b)) {
          if (runPlaced) return null;
          runPlaced = true;
          return (
            <Fragment key="tool-run">
              {/* several tools: the queue is the whole view (each row opens to input / attempts / result); one tool: the plain run */}
              {tools.length >= 2 ? (
                <TaskQueue tools={tools} reasoning={reasoning.filter(inRun)} />
              ) : (
                <ToolRun tools={tools} reasoning={reasoning.filter(inRun)} />
              )}
            </Fragment>
          );
        }
        if (b.kind === "mode") return <ModeBadge key={`${b.kind}-${b.id}`} mode={b.mode} />;
        if (b.kind === "reasoning") return <ReasoningBlock key={`${b.kind}-${b.id}`} b={b} />;
        if (b.kind === "runs") return <RunsTable key={`${b.kind}-${b.id}`} b={b} />;
        if (b.kind === "skills") return <SkillCards key={`${b.kind}-${b.id}`} b={b} />;
        if (b.kind === "pipeline_pick") return <PipelinePicker key={`${b.kind}-${b.id}`} steps={b.steps} onConfirm={onConfirm} />;
        if (b.kind === "pipeline") return <PipelineChip key={`${b.kind}-${b.id}`} pipelineId={b.pipelineId} runReady={b.runReady} />;
        return <AgentPicker key={`${b.kind}-${b.id}`} b={b} onConfirm={onConfirm} />;
      })}
    </div>
  );
}
