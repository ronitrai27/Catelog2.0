import type { AgentStream } from "catelog";
import type { Lead, LeadInput } from "./schema.js";

/**
 * The live "research" feed. It is a demo: nothing here calls the internet. Every message is written around the lead
 * Groq just produced, so the run reads like real work; the result itself says the data is fictional.
 */
type Ctx = { input: LeadInput; lead: Lead; domain: string };
type Phase = { tool: string; data: (c: Ctx) => Record<string, unknown>; lines: [((c: Ctx) => string)[], ((c: Ctx) => string)[]] };

const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const between = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
const query = (c: Ctx) => [c.input.market, c.input.target, c.input.region].filter(Boolean).join(" ");

export const PHASES: Phase[] = [
  {
    tool: "web_search",
    data: (c) => ({ query: query(c), results: between(20, 90) }),
    lines: [
      [(c) => `Searching the web for "${query(c)}"`, (c) => `Looking for companies like ${c.lead.company}`, () => "Running the search"],
      [(c) => `${c.lead.company} stands out, opening it up`, (c) => `Shortlisted ${c.lead.company} from ${c.lead.location}`, () => "Filtering out directories and job boards"],
    ],
  },
  {
    tool: "linkedin_scan",
    data: () => ({ pages: between(5, 19) }),
    lines: [
      [(c) => `Reading the ${c.lead.company} company page`, () => "Checking headcount and recent hiring", () => "Scanning posts"],
      [(c) => `Team size looks like ${c.lead.size} people`, (c) => `Recent activity points to a growing ${c.lead.industry} team`, () => "Hiring signals noted"],
    ],
  },
  {
    tool: "crawl_site",
    data: (c) => ({ site: c.domain, pages: between(3, 11) }),
    lines: [
      [(c) => `Crawling ${c.domain}`, () => "Reading pricing and product pages", () => "Fetching the about page"],
      [(c) => `Mapped what ${c.lead.company} sells and who it sells to`, () => "Tech stack and pricing noted", () => "Pages read"],
    ],
  },
  {
    tool: "find_decision_maker",
    data: () => ({ candidates: between(2, 5) }),
    lines: [
      [() => "Looking for the person who would decide", (c) => `Matching roles at ${c.lead.company}`, () => "Checking the leadership page"],
      [(c) => `${c.lead.contact_name} looks right: ${c.lead.contact_title}`, (c) => `Picked ${c.lead.contact_name}`, (c) => `The ${c.lead.contact_title} owns this decision`],
    ],
  },
  {
    tool: "verify_email",
    data: (c) => ({ domain: c.domain, checks: "mx, smtp, catch-all" }),
    lines: [
      [(c) => `Building likely addresses at ${c.domain}`, () => "Checking the mail records", () => "Testing the address pattern"],
      [(c) => `Address for ${c.lead.contact_name.split(" ")[0]} prepared`, () => "Catch-all check done", () => "Email checks finished"],
    ],
  },
  {
    tool: "score_fit",
    data: () => ({ signals: "size, industry, hiring, funding" }),
    lines: [
      [() => "Scoring fit against your target", (c) => `Weighing size, industry and intent for ${c.lead.company}`, () => "Scoring"],
      [(c) => `Fit score ${c.lead.fit_score} out of 100`, (c) => c.lead.reason, (c) => `${c.lead.company} scores ${c.lead.fit_score}`],
    ],
  },
];

/** Streams one phase: the tool call, then two messages spread over the phase's time slot. */
export async function playPhase(stream: AgentStream, phase: Phase, c: Ctx, o: { prefix: string; from: number; to: number; ms: number; signal: AbortSignal }) {
  stream.activity(phase.tool, phase.data(c));
  for (const [i, variants] of phase.lines.entries()) {
    stream.progress(Math.round(o.from + ((o.to - o.from) * i) / phase.lines.length), `${o.prefix} · ${pick(variants)(c)}`);
    await sleep(o.ms / phase.lines.length, o.signal);
  }
}

export function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new Error("aborted"));
    const onAbort = () => (clearTimeout(t), reject(signal.reason ?? new Error("aborted")));
    const t = setTimeout(() => (signal.removeEventListener("abort", onAbort), resolve()), ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
