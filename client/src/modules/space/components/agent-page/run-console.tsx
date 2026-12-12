"use client";

import React from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  downloadDocx,
  downloadPdf,
  outputToMarkdown,
  publicOutput,
} from "@/lib/export-output";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type RunEvent = {
  seq: number;
  type: string;
  dataJson: string;
  at: number;
};

function parse(json: string): any {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

type Line = {
  title: string;
  /** Quiet text after the title. */
  detail?: string;
  /** 0 to 100 on progress rows: drawn as a small bar in front of the text. */
  percent?: number;
  /** 0 = the run itself, 1 = something that happened inside it. */
  lane: 0 | 1;
  tone?: "ok" | "err";
};

const sentence = (s: string) => {
  const t = s.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const clip = (s: string, max = 160) => (s.length > max ? `${s.slice(0, max)}…` : s);

/** `{ node: "planStep" }` reads as "node: planStep", not as JSON. */
function describe(data: unknown): string | undefined {
  if (data === null || data === undefined || data === "") return undefined;
  if (typeof data !== "object") return clip(String(data));
  return clip(
    Object.entries(data as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(" · "),
  );
}

function toLine(e: RunEvent): Line {
  const d = parse(e.dataJson) ?? {};
  switch (e.type) {
    case "task.progress": {
      const percent = typeof d.percent === "number" ? Math.min(100, Math.max(0, Math.round(d.percent))) : undefined;
      return { lane: 1, title: d.message ? String(d.message) : "Working", percent };
    }
    case "task.activity":
      return { lane: 1, title: sentence(String(d.activity_type ?? "activity")), detail: describe(d.data) };
    case "task.status":
      return { lane: 0, title: `Agent ${String(d.status).replace(/_/g, " ")}` };
    case "health":
      return d.ok
        ? { lane: 1, title: "Agent server healthy", detail: typeof d.latencyMs === "number" ? `${d.latencyMs} ms` : undefined }
        : { lane: 1, title: "Agent server did not answer its health check", tone: "err" };
    case "schema.check":
      return d.valid
        ? { lane: 0, title: "Output matches the agent's schema" }
        : { lane: 1, title: "Output broke the schema", detail: String(d.problem ?? ""), tone: "err" };
    case "task.completed":
      return { lane: 0, title: "Completed", detail: "See the Output tab", tone: "ok" };
    case "task.failed":
      return { lane: 0, title: String(d.error?.message ?? "Unknown error"), tone: "err" };
    case "run.note":
      return { lane: 0, title: String(d.message ?? ""), tone: d.level === "error" ? "err" : undefined };
    default:
      return { lane: 1, title: sentence(e.type.replace(/\./g, " ")), detail: describe(d) };
  }
}

/** Drops what only repeats a neighbouring row: streamed text, node ticks behind a progress line, older health pings. */
export function visibleEvents(events: RunEvent[]): RunEvent[] {
  const hasProgress = events.some((e) => e.type === "task.progress");
  const kept = events.filter(
    (e) => e.type !== "task.delta" && !(hasProgress && e.type === "task.activity" && parse(e.dataJson)?.activity_type === "node_finished"),
  );
  return kept.filter((e, i) => !(e.type === "health" && kept[i + 1]?.type === "health" && parse(e.dataJson)?.ok));
}

/** x of each lane, and y of a row's dot, in px. */
const LANE_X = [10, 26] as const;
const DOT_Y = 18;

/** The thin line into and out of a row's dot; it bends where the lane changes. */
function Rail({ from, lane, last, tone, current }: { from: 0 | 1 | null; lane: 0 | 1; last: boolean; tone?: Line["tone"]; current: boolean }) {
  const x = LANE_X[lane];
  const px = from === null ? x : LANE_X[from];
  return (
    <span aria-hidden className="relative w-9 shrink-0 self-stretch">
      <svg className="absolute inset-0 h-full w-full text-border" fill="none" stroke="currentColor" strokeWidth="1.25">
        {from !== null && <path d={`M${px} 0 C${px} ${DOT_Y / 2} ${x} ${DOT_Y / 2} ${x} ${DOT_Y}`} />}
        {!last && <line x1={x} x2={x} y1={DOT_Y} y2="100%" />}
      </svg>
      <span
        className={cn(
          "absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-neutral-400 dark:bg-neutral-500",
          tone === "ok" && "bg-emerald-500 ring-4 ring-emerald-500/15 dark:bg-emerald-500",
          tone === "err" && "bg-red-500 ring-4 ring-red-500/15 dark:bg-red-500",
          current && "animate-pulse bg-foreground ring-4 ring-foreground/10 dark:bg-foreground",
        )}
        style={{ left: x, top: DOT_Y }}
      />
    </span>
  );
}

/** Live trace of a run: a quiet timeline that fills the available height. */
export function RunConsole({
  events,
  base,
  live,
  runLabel,
  error,
}: {
  events: RunEvent[] | undefined;
  base: number;
  live: boolean;
  runLabel: string;
  error?: string | null;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  // The answer itself lives in the Output tab, so streamed output chunks are not repeated in the trace
  const shown = visibleEvents(events ?? []);
  const lines = shown.map(toLine);
  const count = shown.length;
  React.useEffect(() => {
    if (live) ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: "smooth" });
  }, [count, live]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-background font-sans">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <span className="truncate text-[13px] font-medium text-foreground">{runLabel}</span>
        <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          {live ? (
            <>
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
            </>
          ) : (
            "Ended"
          )}
          <span>·</span>
          <span className="tabular-nums">
            {count} {count === 1 ? "event" : "events"}
          </span>
        </span>
      </div>

      <div ref={ref} className="min-h-0 flex-1 overflow-y-auto">
        {count === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">
            {live ? "Waiting for the agent to report in…" : "No events were recorded."}
          </p>
        ) : (
          <ol className="px-2 py-2">
            {shown.map((e, i) => {
              const l = lines[i];
              return (
                <li key={e.seq} className="flex rounded-lg pr-3 transition-colors hover:bg-muted/60">
                  <Rail
                    from={i === 0 ? null : lines[i - 1].lane}
                    lane={l.lane}
                    last={i === count - 1}
                    tone={l.tone}
                    current={live && i === count - 1 && !l.tone}
                  />
                  <span className={cn("min-w-0 flex-1 py-2 text-[13px] leading-5 break-words", l.lane === 1 && "pl-1")}>
                    {l.percent !== undefined && (
                      <span className="mr-3 inline-flex items-center gap-2 align-middle">
                        <span className="h-1 w-14 shrink-0 overflow-hidden rounded-full bg-violet-500/15">
                          <span className="block h-full rounded-full bg-violet-400" style={{ width: `${l.percent}%` }} />
                        </span>
                        <span className="w-9 whitespace-nowrap text-right text-[11px] tabular-nums text-muted-foreground">{l.percent}%</span>
                      </span>
                    )}
                    <span
                      className={cn(
                        l.lane === 0 ? "font-medium text-foreground" : "text-foreground/80",
                        l.tone === "err" && "text-red-600 dark:text-red-400",
                      )}
                    >
                      {l.title}
                    </span>
                    {l.detail && <span className="ml-2 text-xs text-muted-foreground">{l.detail}</span>}
                  </span>
                  <span className="shrink-0 py-2 pl-3 text-[11px] leading-5 tabular-nums text-muted-foreground">
                    +{((e.at - base) / 1000).toFixed(1)}s
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {error && !lines.some((l) => l.tone === "err" && l.title === error) && (
          <p className="mx-4 mb-4 rounded-lg bg-red-500/10 px-3 py-2.5 text-[13px] text-red-600 dark:text-red-400">{error}</p>
        )}
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = React.useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 gap-1 px-2 text-xs"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      {done ? "Copied" : "Copy"}
    </Button>
  );
}

const isText = (v: unknown): v is string => typeof v === "string";

function Markdown({ children }: { children: string }) {
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed text-foreground">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          strong: ({ children }) => (
            <strong className="font-semibold">{children}</strong>
          ),
          a: ({ children, href }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-2"
            >
              {children}
            </a>
          ),
          ul: ({ children }) => (
            <ul className="ml-5 list-disc space-y-1">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="ml-5 list-decimal space-y-1">{children}</ol>
          ),
          h1: ({ children }) => (
            <h3 className="text-lg font-semibold">{children}</h3>
          ),
          h2: ({ children }) => (
            <h3 className="text-base font-semibold">{children}</h3>
          ),
          h3: ({ children }) => (
            <h4 className="text-sm font-semibold">{children}</h4>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-border pl-3 text-muted-foreground">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="border-border" />,
          code: ({ className, children }) =>
            className ? (
              <code className={`${className} font-mono text-xs`}>
                {children}
              </code>
            ) : (
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                {children}
              </code>
            ),
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-3">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-left text-sm">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-muted/50">{children}</thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-border px-3 py-2 font-medium">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-border px-3 py-2">{children}</td>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** "Download as" with the PDF and DOC icons; clicking opens the two download buttons below it. */
export function DownloadAs({
  markdown,
  title,
  filename,
}: {
  markdown: string;
  title: string;
  filename: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<"pdf" | "doc" | null>(null);
  const run = async (kind: "pdf" | "doc") => {
    setBusy(kind);
    try {
      await (kind === "pdf" ? downloadPdf : downloadDocx)(
        markdown,
        title,
        filename,
      );
      toast.success(
        kind === "pdf" ? "Downloaded PDF file" : "Downloaded DOC file",
      );
    } catch (err: any) {
      toast.error(
        err?.message || `Failed to download ${kind.toUpperCase()} file`,
      );
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="relative">
      <Button
        variant="outline"
        size="sm"
        className="h-8 bg-neutral-50! gap-2 px-2.5 text-xs"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        Download as
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/pdf.svg"
          alt="PDF"
          className="size-7 shrink-0 object-contain"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/doc.svg"
          alt="DOC"
          className="size-5 shrink-0 object-contain"
        />
        <ChevronDown
          className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </Button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-1.5 flex gap-2 rounded-lg border border-border bg-popover p-1.5 shadow-md">
          <Button
            variant="outline"
            size="sm"
            className="gap-2 text-xs"
            disabled={busy !== null}
            onClick={() => run("pdf")}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/pdf.svg"
              alt="PDF"
              className="size-7 shrink-0 object-contain"
            />
            {busy === "pdf" ? "Preparing…" : "PDF"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 text-xs"
            disabled={busy !== null}
            onClick={() => run("doc")}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/doc.svg"
              alt="DOC"
              className="size-5 shrink-0 object-contain"
            />
            {busy === "doc" ? "Preparing…" : "DOC"}
          </Button>
        </div>
      )}
    </div>
  );
}

/** What the agent returned. Text fields read as text; everything else as formatted JSON. */
export function RunOutput({
  outputJson,
  status,
  filename = "agent-output",
  title = "Agent output",
}: {
  outputJson: string | null;
  status: string;
  filename?: string;
  title?: string;
}) {
  if (!outputJson) {
    const active =
      status === "awaiting_input" ||
      status === "queued" ||
      status === "running";
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border px-6 py-12 text-center">
        <p className="text-sm font-medium">
          {active ? "No output yet" : "No output"}
        </p>
        <p className="text-xs text-muted-foreground">
          {active
            ? "The answer appears here as soon as the agent finishes."
            : status === "succeeded"
              ? "This run finished before results were saved, so its answer is not available. Run the agent again to see it here."
              : "This run ended without returning an answer."}
        </p>
      </div>
    );
  }

  const value = publicOutput(parse(outputJson)) as any;
  const truncated =
    value &&
    typeof value === "object" &&
    (value as any).truncated === true &&
    typeof (value as any).preview === "string";
  const pretty = truncated
    ? (value as any).preview
    : JSON.stringify(value, null, 2);
  const sections =
    !truncated && value && typeof value === "object" && !Array.isArray(value)
      ? Object.entries(value as Record<string, unknown>)
      : null;

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-auto">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Result
        </h3>
        <CopyButton text={pretty} />
      </div>
      {truncated && (
        <p className="text-[11px] text-muted-foreground">
          Long output, showing the start only.
        </p>
      )}
      {sections ? (
        sections.map(([key, v]) => (
          <section
            key={key}
            className="overflow-hidden rounded-xl border border-border"
          >
            <div className="border-b border-border bg-muted/50 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
              {key}
            </div>
            {isText(v) ? (
              <div className="p-3">
                <Markdown>{v}</Markdown>
              </div>
            ) : (
              <pre className="max-h-96 overflow-auto p-3 font-mono text-xs leading-relaxed">
                {JSON.stringify(v, null, 2)}
              </pre>
            )}
          </section>
        ))
      ) : (
        <pre className="overflow-auto rounded-xl border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
          {pretty}
        </pre>
      )}
    </div>
  );
}

/** Older runs have no stored result; the agent's own "finished" event may still carry it. */
export function outputFromEvents(
  events: RunEvent[] | undefined,
): string | null {
  const done = events?.find((e) => e.type === "task.completed");
  if (!done) return null;
  const d = parse(done.dataJson);
  if (!d) return null;
  if (d.truncated && typeof d.preview === "string") return done.dataJson;
  return d.output === undefined ? null : JSON.stringify(d.output);
}
