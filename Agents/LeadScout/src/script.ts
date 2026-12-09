import type { AgentStream } from "catelog";
import type { LeadInput } from "./schema.js";

/** One fake research phase per slot. Labels are shown live in the run view; nothing here calls the internet. */
type Phase = { tool: string; label: (c: Ctx) => string; data: (c: Ctx) => Record<string, unknown> };
type Ctx = { input: LeadInput; n: number; total: number; company?: string };

const SOURCES = ["Google", "LinkedIn", "Crunchbase", "Product Hunt", "G2", "Tracxn", "company careers pages", "news"];
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const q = (c: Ctx) => [c.input.market, c.input.target, c.input.region].filter(Boolean).join(" ");

export const PHASES: Phase[] = [
  { tool: "web_search", label: (c) => `Searching ${pick(SOURCES)} for "${q(c)}" prospects`, data: (c) => ({ query: q(c), results: 20 + Math.floor(Math.random() * 80) }) },
  { tool: "linkedin_scan", label: () => "Scanning LinkedIn company pages and recent hiring", data: () => ({ pages: 5 + Math.floor(Math.random() * 15) }) },
  { tool: "crawl_site", label: () => "Crawling candidate website: pricing, team, tech stack", data: () => ({ pages: 3 + Math.floor(Math.random() * 9) }) },
  { tool: "find_decision_maker", label: () => "Finding the decision-maker and their role", data: () => ({ candidates: 2 + Math.floor(Math.random() * 4) }) },
  { tool: "verify_email", label: () => "Verifying email: MX record, SMTP handshake, catch-all check", data: () => ({ checks: ["mx", "smtp", "catch_all"] }) },
  { tool: "score_fit", label: () => "Scoring ICP fit: size, industry, intent signals", data: () => ({ signals: ["size", "industry", "hiring", "funding"] }) },
];

export function emitPhase(stream: AgentStream, phase: Phase, c: Ctx, pct: number) {
  const label = phase.label(c);
  stream.activity("tool_call", { tool: phase.tool, lead: c.n, ...phase.data(c) });
  stream.progress(pct, `Lead ${c.n}/${c.total} · ${label}`);
}

export function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new Error("aborted"));
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), reject(signal.reason ?? new Error("aborted"))), { once: true });
  });
}
