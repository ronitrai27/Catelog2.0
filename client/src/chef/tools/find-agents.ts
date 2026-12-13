import { z } from "zod";
import { api } from "../../../convex/_generated/api";
import { searchRanked } from "@/search/query";
import { ensureIndexed, ensureTaskIndexed } from "@/search/sync";
import { isConnectionError } from "@/search/db";
import { skipPostgresSearch } from "@/search/flags";
import { queryTags, searchTask, taskOnly } from "@/search/task";
import { chefRequest, toolSignal, type ChefRequest } from "./context";
import { parseSelection } from "./selection";
import { asTransient } from "./transient";
import { untrusted } from "./untrusted";

/** What the model may pass. Anything else is rejected with a readable message, never thrown. */
export const FindAgentsArgs = z.object({
  // First on purpose: the model writes it first, so the UI can stream it as the "thinking" line right away.
  plan: z
    .string()
    .max(240)
    .default("")
    .describe("Write this FIRST. One short sentence: what the user wants and how you will search (the user reads it)."),
  query: z
    .string()
    .trim()
    .min(1, "query is empty")
    .max(200)
    .describe(
      "The task in the user's own words (e.g. research the Indian SaaS market) or the agent name they gave (e.g. Nova research).",
    ),
  mode: z
    .enum(["task", "name", "top"])
    .default("task")
    .describe(
      'Use "top" when the user asks for the best, top or most popular agents, with or without a topic ("best agents", "top research agents"): ' +
        'query is the user\'s own words, results are ranked by rating. ' +
        'Use "name" ONLY when the user gave a specific agent name, even misspelled (e.g. "Nova research", "job fit agent"). ' +
        'A described job ("an agent for my report", "research the Indian SaaS market") is a task: use "task". When unsure, use "task".',
    ),
  hosting: z
    .enum(["any", "marketplace", "self_hosted"])
    .default("any")
    .describe(
      'Where the agent runs. "marketplace" = hosted: Catelog runs it (SDK or n8n based) and the user can run it here. ' +
        '"self_hosted" = open-source agent the user installs and runs themselves (personal assistants, local agents); Catelog never runs it. ' +
        'Use "self_hosted" when the user asks for a self hosted / open source / local / own-server agent, "marketplace" when they want one that runs here, "any" otherwise.',
    ),
  limit: z.number().int().min(1).max(10).default(6).describe("How many agents to return (default 6, max 10: pass 10 only when the user asks for 10)."),
});
export type FindAgentsArgs = z.infer<typeof FindAgentsArgs>;

/** The only agent facts the user sees in the picker. */
export type AgentCard = {
  slug: string;
  name: string;
  logoUrl?: string;
  ratingAvg: number;
  ratingCount: number;
  models: { id: string; provider?: string }[];
  /** "self_hosted" agents are installed and run by the user; Catelog never runs them. */
  hosting?: "marketplace" | "self_hosted";
};

export type FindAgentsResult = {
  ok: boolean;
  /** Plain text for the model: what was found, or exactly what went wrong and what to do next. */
  text: string;
  agents: AgentCard[];
  /** The user has to pick (several candidates). False when one agent is a clear match. */
  needsChoice: boolean;
  /** Slug to highlight first (the exact name match, or the best ranked). */
  preselect?: string;
};

type Enriched = {
  id: string;
  slug: string;
  name: string;
  description: string;
  capabilities: string[];
  logoUrl?: string;
  tags: string[];
  models: { id: string; provider?: string }[];
  ratingAvg: number;
  ratingCount: number;
  totalRuns: number;
  successRate: number | null;
  avgLatencyMs: number | null;
  pricingShape: string | null;
  priceFromMicros: number | null;
  hosting?: "marketplace" | "self_hosted";
  build?: "sdk" | "n8n" | "open_source";
  selfHost?: {
    repoUrl: string;
    license: string | null;
    runtime: string[];
    frameworks: string[];
    installCommand: string | null;
    setupSummary: string | null;
  } | null;
};

// ─── names ───

/** "Nova  Research!" and "nova-research" are the same name. */
export function normName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "i want the nova research agent" -> "nova research". Only a second try when the model's query finds nothing exact. */
function cleanRef(text: string): string {
  return normName(text)
    .replace(/^(please |pls )?(i |we )?(want|need|use|run|pick|choose|select|try|get|give me|show me|find)( me)?( to use)? /, "")
    .replace(/^(the|an|a) /, "")
    .replace(/ (agent|agents)$/, "")
    .replace(/^agent /, "")
    .trim();
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) => {
    const row = new Array<number>(b.length + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** How close an agent's name is to what the user typed, 0..1. 1 = same name once normalised. */
export function nameSimilarity(name: string, ref: string): number {
  const n = normName(name);
  const r = normName(ref);
  if (!r || !n) return 0;
  if (n === r) return 1;
  if (n.startsWith(r) || r.startsWith(n)) return 0.9;
  const typo = 1 - editDistance(n, r) / Math.max(n.length, r.length);
  const nt = new Set(n.split(" "));
  const rt = r.split(" ");
  const overlap = rt.filter((t) => nt.has(t)).length / Math.max(nt.size, rt.length);
  return Math.max(typo, overlap * 0.8);
}

// ─── ranking ───

const PRIOR_RATING = 3.5;
const PRIOR_WEIGHT = 3;

/**
 * Relevance decides; track record only breaks ties between agents that fit about equally.
 * `fit` is 0.7..1 (1 = best match of the search), so the most a perfect record can add (x1.0 vs x0.85) never lifts
 * an edge match over the best one: reviews and runs cannot push the wrong agent to the top.
 */
function rank(a: Enriched, fit: number): { score: number; reasons: string[] } {
  const bayes = (a.ratingCount * a.ratingAvg + PRIOR_WEIGHT * PRIOR_RATING) / (a.ratingCount + PRIOR_WEIGHT);
  const quality = (bayes - 1) / 4;
  const reliability = a.successRate ?? 0.5;
  const speed = a.avgLatencyMs === null ? 0.5 : 1 / (1 + a.avgLatencyMs / 20_000);
  const record = 0.5 * quality + 0.35 * reliability + 0.15 * speed;
  const score = fit * (0.85 + 0.15 * record);

  const reasons: string[] = [];
  if (fit >= 0.95) reasons.push("description matches the task best");
  else if (fit >= 0.85) reasons.push("description is a close match for the task");
  if (a.ratingCount >= 5 && a.ratingAvg >= 4.3) reasons.push(`well reviewed (${a.ratingAvg.toFixed(1)} stars, ${a.ratingCount} reviews)`);
  else if (a.ratingCount === 0) reasons.push("no reviews yet");
  if (a.successRate !== null && a.totalRuns >= 10 && a.successRate >= 0.95) reasons.push(`${Math.round(a.successRate * 100)}% of runs succeed`);
  if (a.avgLatencyMs !== null && a.avgLatencyMs < 10_000) reasons.push("fast");
  return { score, reasons };
}

const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

function line(i: number, a: Enriched, reasons: string[]): string {
  const parts = [
    a.capabilities.length ? `does: ${a.capabilities.slice(0, 4).join("; ")}` : null,
    a.ratingCount > 0 ? `${a.ratingAvg.toFixed(1)} stars from ${a.ratingCount} review${a.ratingCount === 1 ? "" : "s"}` : "no reviews yet",
    a.successRate !== null ? `${Math.round(a.successRate * 100)}% success over ${a.totalRuns} runs` : "no runs yet",
    a.avgLatencyMs !== null ? `avg ${(a.avgLatencyMs / 1000).toFixed(1)}s` : null,
    a.priceFromMicros !== null ? `from ${usd(a.priceFromMicros)} (${a.pricingShape?.replace("_", " ")})` : null,
    a.models.length ? `models: ${[...new Set(a.models.map((m) => m.id))].join(", ")}` : null,
  ].filter(Boolean);
  // the description is what the model judges the fit on, so it gets most of it
  const desc = a.description.length > 400 ? `${a.description.slice(0, 397)}…` : a.description;
  const where =
    a.hosting === "self_hosted"
      ? `SELF-HOSTED open-source agent (the user installs and runs it; Catelog cannot run it)${
          a.selfHost ? `: repo ${a.selfHost.repoUrl}${a.selfHost.license ? `, ${a.selfHost.license}` : ""}${a.selfHost.runtime.length ? `, ${a.selfHost.runtime.join("/")}` : ""}${a.selfHost.installCommand ? `, install: ${a.selfHost.installCommand}` : ""}` : ""
        }`
      : `runs on the marketplace (${a.build === "n8n" ? "n8n" : "SDK"})`;
  return `${i}. ${a.name} — ${desc}\n   ${where}\n   ${parts.join(" · ")}${reasons.length ? `\n   why: ${reasons.join("; ")}` : ""}`;
}

const toCard = (a: Enriched): AgentCard => ({
  slug: a.slug,
  name: a.name,
  logoUrl: a.logoUrl,
  ratingAvg: a.ratingAvg,
  ratingCount: a.ratingCount,
  models: a.models,
  hosting: a.hosting,
});

const fail = (text: string): FindAgentsResult => ({ ok: false, text, agents: [], needsChoice: false });

// ─── search + enrich ───

/** Requests that fell back to Convex because the main search database was down. */
const degraded = new WeakSet<ChefRequest>();

/** True once a search of this request had to skip the main search database. */
export const searchWasDegraded = (req: ChefRequest) => degraded.has(req);

/** The model must tell the user why this took longer, so nobody blames the app. */
const DEGRADED_NOTE =
  "NOTE for the user: the main search database was unreachable, so the answer came from a simpler name match and took a few extra seconds. " +
  "Say this in one short, friendly sentence and apologise for the wait.";

/** The same, for a search by task or by rating. */
const DEGRADED_TASK_NOTE =
  "NOTE for the user: the main search database was unreachable, so these come from a simpler match on descriptions, tags and ratings and may miss an agent. " +
  "Say this in one short, friendly sentence and apologise for the wait.";

/** Name match straight from Convex, when the main search database is down. Names only: no meaning search. */
async function convexNameCandidates(req: ChefRequest, q: string) {
  const all = (await req.convex.query(api.chefAgents.listForIndex, {})) as { id: string; name: string }[];
  const near = all
    .map((a) => ({ id: a.id, sim: nameSimilarity(a.name, q) }))
    .filter((c) => c.sim >= 0.55)
    .sort((x, y) => y.sim - x.sim)
    .slice(0, 8);
  if (near.length === 0) return [];
  const rows = (await req.convex.query(api.chefAgents.enrich, { ids: near.map((c) => c.id) })) as Enriched[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return near.flatMap((c, i) => {
    const a = byId.get(c.id);
    return a ? [{ a, fit: Math.max(0.2, 1 - i * 0.07) }] : [];
  });
}

/** How long the search database gets before the user is told it is slow. */
const SLOW_DB_NOTICE_MS = 5_000;
const noticed = new WeakSet<ChefRequest>();

/** Runs a database step; if it is still waiting after a few seconds, the user gets a toast so they know why it is slow. */
async function withSlowNotice<T>(req: ChefRequest, fn: () => Promise<T>): Promise<T> {
  const timer = setTimeout(() => {
    if (noticed.has(req)) return;
    noticed.add(req);
    req.notify?.("notice", {
      level: "warning",
      title: "Temporary network failure",
      description: "Our search database is slow to respond, so this may take a little longer than usual.",
    });
  }, SLOW_DB_NOTICE_MS);
  try {
    return await fn();
  } finally {
    clearTimeout(timer);
  }
}

/** Name lookup. Uses the search index; when the database is unreachable it matches names in Convex instead. */
async function candidates(req: ChefRequest, q: string) {
  if (skipPostgresSearch()) return convexNameCandidates(req, q); // MAKE_SKIP_POSTGRES_SEARCH: Convex only, no database call, no "database down" notes
  if (degraded.has(req)) return convexNameCandidates(req, q); // already known to be down: do not wait again
  try {
    return await withSlowNotice(req, () => indexCandidates(req, q));
  } catch (e) {
    if (!isConnectionError(e)) throw e;
    console.error("[chef:find_agents] search database unreachable, matching names in Convex:", e instanceof Error ? e.message : e);
    degraded.add(req);
    return convexNameCandidates(req, q);
  }
}

/** Index candidates in name order, then Convex facts. Archived and suspended agents do not survive the Convex step. */
async function indexCandidates(req: ChefRequest, q: string) {
  await ensureIndexed(req.convex); // waits only when the index is empty; otherwise refreshes in the background
  const found = await searchRanked(q, { exact: 6, related: 8, similar: 0 });

  const ordered: { id: string }[] = [];
  const seen = new Set<string>();
  for (const h of [...found.exact, ...found.related]) {
    if (!h.id || seen.has(h.id)) continue;
    seen.add(h.id);
    ordered.push(h);
  }
  const out: { a: Enriched; fit: number }[] = [];
  if (ordered.length === 0) return out;

  const rows = (await req.convex.query(api.chefAgents.enrich, { ids: ordered.map((h) => h.id) })) as Enriched[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  ordered.forEach((h, i) => {
    const a = byId.get(h.id); // archived and suspended agents have no row here
    if (!a) return;
    out.push({ a, fit: Math.max(0.2, 1 - i * 0.07) });
  });
  return out;
}

/**
 * One agent by name for get_agent_details: the exact name, or a single clearly closest name (typos, "nova").
 * When several names are about as close, nothing is picked and `options` lists them.
 */
export async function lookupByName(req: ChefRequest, ref: string): Promise<{ match?: { id: string; name: string }; options: string[] }> {
  const pool = await candidates(req, ref);
  const exact = pool.find((c) => normName(c.a.name) === normName(ref));
  if (exact) return { match: { id: exact.a.id, name: exact.a.name }, options: [] };
  const close = pool
    .map((c) => ({ a: c.a, sim: nameSimilarity(c.a.name, ref) }))
    .filter((c) => c.sim >= 0.55)
    .sort((x, y) => y.sim - x.sim);
  const [first, second] = close;
  if (first && first.sim >= 0.7 && (!second || first.sim - second.sim >= 0.1)) {
    return { match: { id: first.a.id, name: first.a.name }, options: [] };
  }
  return { options: close.slice(0, 4).map((c) => c.a.name) };
}

/** Find the agent the user named (exact or approximate), whatever the model passed. */
async function byName(req: ChefRequest, modelQuery: string, limit: number, strict: boolean): Promise<FindAgentsResult> {
  const refs = [...new Set([modelQuery, cleanRef(req.lastUserText)].filter((r) => normName(r).length >= 2))];
  let pool: { a: Enriched; fit: number }[] = [];
  let exact: Enriched | undefined;
  let usedRef = refs[0] ?? modelQuery;

  for (const ref of refs) {
    const found = await candidates(req, ref);
    const hit = found.find((c) => normName(c.a.name) === normName(ref));
    if (!pool.length || hit) {
      pool = found;
      usedRef = ref;
    }
    if (hit) {
      exact = hit.a;
      break;
    }
  }

  if (strict) {
    // the user clicked a card: one agent, by exact name, no more questions
    return exact
      ? {
          ok: true,
          text: `The user selected "${exact.name}".\n${untrusted(line(1, exact, []))}`,
          agents: [toCard(exact)],
          needsChoice: false,
          preselect: exact.slug,
        }
      : fail(
          `The user selected "${usedRef}" but no agent found currently has exactly that name. Tell them it is no longer available and offer to search again.`,
        );
  }

  const similar = pool
    .map((c) => ({ a: c.a, sim: nameSimilarity(c.a.name, usedRef) }))
    .filter((c) => c.sim >= 0.55 && c.a.id !== exact?.id)
    .sort((x, y) => y.sim - x.sim)
    .map((c) => c.a);

  const list = [...(exact ? [exact] : []), ...similar].slice(0, limit);
  if (list.length === 0 && degraded.has(req)) {
    // Database down: only names could be checked, which is enough to say nothing is called that
    return fail(
      `No agent found currently with a name like "${usedRef}". Tell the user plainly that no agent has that name. ${DEGRADED_NOTE} ` +
        `Offer to search by the task they need done once things are back to normal.`,
    );
  }
  if (list.length === 0) {
    // Nothing is called that. The model may have used "name" for what is really a task ("bestresearch agent"),
    // so search by meaning before giving up; only when that finds nothing too is it "No agent found currently".
    const byMeaning = await byTask(req, usedRef, limit, "any");
    if (byMeaning.ok) {
      return { ...byMeaning, text: `No agent is named "${usedRef}", so this is a search by meaning instead.
${byMeaning.text}` };
    }
    return fail(
      `No agent found currently with a name like "${usedRef}". Tell the user: "No agent found currently." Do not guess a name; offer to search by the task they need done instead.`,
    );
  }

  const needsChoice = list.length > 1;
  const head = exact
    ? needsChoice
      ? `Exact match "${exact.name}", plus ${list.length - 1} similarly named. The user will pick one in the card list.`
      : `Exact match "${exact.name}". It is the only agent with that name.`
    : `No agent is named exactly "${usedRef}". Closest names (the user will pick one in the card list):`;
  return {
    ok: true,
    text: `${head}\n${untrusted(list.map((a, i) => line(i + 1, a, [])).join("\n"))}${degraded.has(req) ? `\n${DEGRADED_NOTE}` : ""}`,
    agents: list.map(toCard),
    needsChoice,
    preselect: exact?.slug ?? list[0].slug,
  };
}

/** Words that carry no topic when matching descriptions without the meaning index. */
const KEYWORD_STOP = new Set(
  "a an and are as at be best by can do find for from get give good great i in is it me my of on or our show some tell that the their them this to top we what which who with you your agent agents tool tools ai help want need looking list please pls ranked rating rated rank".split(" "),
);
const tokenize = (s: string) =>
  normName(s)
    .split(" ")
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w))
    .filter((w) => w.length >= 3 && !KEYWORD_STOP.has(w));

/** Words that point back at agents already shown, or only say "do something with them": never a topic to search. */
const REFERENCE_WORDS = new Set(
  "compare comparison comparing versus vs those these them they both above previous earlier same one ones first second third fourth last it that this yes yeah yep sure okay ok go ahead do any detail details info more about tell explain difference differences between".split(" "),
);
const REFERENCE_RE = /\b(compare|comparison|versus|vs|those|these|them|both|the (first|second|third|last) one|that one|this one|yes|details?|difference)\b/i;

/** The words of an ask that name a topic (a job, a field, a kind of agent), after filler and reference words. */
const topicWords = (s: string) => tokenize(s).filter((w) => !REFERENCE_WORDS.has(w) && !/^\d+$/.test(w));

/**
 * True when the text only refers back to agents already shown ("compare those 3 agents", "yes compare", "details of
 * the first one") and names no topic of its own: searching it would return random agents, so it must not be searched.
 */
export function isReferenceOnly(text: string): boolean {
  return REFERENCE_RE.test(text) && topicWords(text).length === 0;
}

/** Said to the model when a search for a reference-only ask is refused. */
const REFERENCE_FAIL =
  "Not searched: this asks about agents the user has already been shown, not for new agents. " +
  "Call get_agent_details with the exact names of the shown agents (the note about the agent cards on screen lists them; up to 3). " +
  "If no agents were shown yet, ask the user what task the agents are for.";

/** Said after a successful search, so "find X and compare them" finishes in one turn. */
const COMPARE_NEXT =
  " If the user's message also asks to compare these agents or see their details, call get_agent_details next with up to 3 of these names before answering.";

/**
 * Task search without the meaning index, straight from Convex: tags the ask names count most, then words of the ask
 * found in the name, description and capabilities. Only agents that match something come back.
 */
async function convexTaskCandidates(req: ChefRequest, q: string, limit: number): Promise<{ a: Enriched; fit: number }[]> {
  const all = (await req.convex.query(api.chefAgents.listForIndex, {})) as {
    id: string;
    name: string;
    description: string;
    tags: string[];
    capabilities: string[];
  }[];
  const words = [...new Set(tokenize(taskOnly(q)))];
  const wanted = queryTags(q);
  const scored = all
    .map((a) => {
      const tagHits = a.tags.filter((t) => wanted.has(t)).length;
      const hay = new Set(tokenize(`${a.name} ${a.description} ${a.capabilities.join(" ")}`));
      const wordHits = words.filter((w) => hay.has(w)).length;
      return { id: a.id, score: tagHits * 2 + wordHits };
    })
    .filter((c) => c.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, Math.max(limit, 12));
  if (scored.length === 0) return [];
  const best = scored[0].score;
  const rows = (await req.convex.query(api.chefAgents.enrich, { ids: scored.map((c) => c.id) })) as Enriched[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return scored.flatMap((c) => {
    const a = byId.get(c.id);
    return a ? [{ a, fit: 0.7 + 0.3 * (c.score / best) }] : [];
  });
}

/** Task search: by what each agent is built for (description + tags), not by name. Only agents that fit come back. */
async function taskCandidates(req: ChefRequest, q: string, limit: number): Promise<{ a: Enriched; fit: number }[]> {
  if (skipPostgresSearch()) return convexTaskCandidates(req, q, limit); // MAKE_SKIP_POSTGRES_SEARCH: no embedding, no database
  if (degraded.has(req)) return convexTaskCandidates(req, q, limit); // already known to be down: do not wait again
  try {
    const hits = await withSlowNotice(req, async () => {
      await ensureTaskIndexed(req.convex);
      toolSignal.getStore()?.throwIfAborted(); // timed out or stopped while indexing: do not start the search
      return searchTask(q, limit);
    });
    if (hits === null) throw new Error("TASK_SEARCH_UNAVAILABLE");
    toolSignal.getStore()?.throwIfAborted();
    if (hits.length === 0) return [];
    const rows = (await req.convex.query(api.chefAgents.enrich, { ids: hits.map((h) => h.id) })) as Enriched[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return hits.flatMap((h) => {
      const a = byId.get(h.id); // archived and suspended agents have no row here
      return a ? [{ a, fit: 0.7 + 0.3 * h.relevance }] : [];
    });
  } catch (e) {
    // the database is down, or the meaning search could not embed the ask: answer from Convex instead of failing
    if (!isConnectionError(e) && !(e instanceof Error && e.message === "TASK_SEARCH_UNAVAILABLE")) throw e;
    console.error("[chef:find_agents] task search unavailable, matching descriptions and tags in Convex:", e instanceof Error ? e.message : e);
    degraded.add(req);
    return convexTaskCandidates(req, q, limit);
  }
}

/** Words that only say "good agent", not what it does: what is left after them is the topic. */
const NOT_A_TOPIC =
  /\b(best|top|good|great|popular|recommended|highest|rated|leading|famous|some|the|any|all|what|which|who|are|is|r|u|me|show|list|give|tell|your|you|have|agents?|tools?|options?|ones?|please|pls|hey|hi|hello|for|find|ranked?|ranking|rating|ratings|sorted?|order|ordered|by|in|of|and|on|with|\d+)\b/gi;

/** Highest rated, with few reviews pulled toward an average so one 5-star review does not beat twelve 4.7s. */
const ratingScore = (a: { ratingAvg: number; ratingCount: number }) => (a.ratingAvg * a.ratingCount + 3.5 * 3) / (a.ratingCount + 3);

/** The user named the order ("ranked by rating", "highest rated"): show exactly that, by the stars they see on the cards. */
const asksRatingOrder = (text: string) =>
  /\b(ranked?|sorted?|ordered?)\b[^.]*\brat(ing|ed|ings)\b|\b(highest|top|best)[- ]rated\b|\bby (rating|stars)\b/i.test(text);
type Hosting = "any" | "marketplace" | "self_hosted";
const hostOk = (h: Hosting) => (a: { hosting?: string }) => h === "any" || (h === "self_hosted" ? a.hosting === "self_hosted" : a.hosting !== "self_hosted");
const hostLabel = (h: Hosting) => (h === "self_hosted" ? "self-hosted " : h === "marketplace" ? "marketplace-hosted " : "");
/** When the answer is filtered by hosting, look at more candidates first so the filter does not empty the list. */
const wider = (h: Hosting, limit: number) => (h === "any" ? limit : Math.max(limit, 20));

const byStars = (x: { ratingAvg: number; ratingCount: number }, y: { ratingAvg: number; ratingCount: number }) =>
  y.ratingAvg - x.ratingAvg || y.ratingCount - x.ratingCount;

/** "best agents" / "top research agents": the best rated, overall or within the topic the user named. */
async function byTop(req: ChefRequest, query: string, limit: number, hosting: Hosting): Promise<FindAgentsResult> {
  const topic = `${query} ${req.lastUserText}`.replace(NOT_A_TOPIC, " ").replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();
  let pool: Enriched[];
  if (topic.length >= 3) {
    // the user's own sentence finds more of the topic than the stripped words do (the meaning search cuts off by distance)
    pool = (await taskCandidates(req, req.lastUserText.trim() || topic, wider(hosting, 12))).map((c) => c.a);
  } else {
    const all = (await req.convex.query(api.chefAgents.listForIndex, {})) as { id: string; ratingAvg: number; ratingCount: number }[];
    const best = [...all].sort((x, y) => ratingScore(y) - ratingScore(x)).slice(0, 30);
    pool = (await req.convex.query(api.chefAgents.enrich, { ids: best.map((a) => a.id) })) as Enriched[];
  }
  pool = pool.filter(hostOk(hosting));
  if (pool.length === 0) return byTask(req, query, limit, hosting);
  const stars = asksRatingOrder(`${query} ${req.lastUserText}`);
  const ranked = pool
    .sort((x, y) => (stars ? byStars(x, y) : ratingScore(y) - ratingScore(x)) || y.totalRuns - x.totalRuns)
    .slice(0, limit);
  const scope = topic.length >= 3 ? `for "${topic}"` : "across the marketplace";
  return {
    ok: true,
    text:
      `The ${ranked.length} best rated ${hostLabel(hosting)}agents ${scope}, ${stars ? "highest star rating first" : "best first"}. The user sees them as selectable cards, so do not list them again; ` +
      `say in a sentence or two which stands out and why (its rating and what its description says it does).${COMPARE_NEXT}\n` +
      untrusted(ranked.map((a, i) => line(i + 1, a, rank(a, 1).reasons)).join("\n")) +
      (degraded.has(req) ? `\n${DEGRADED_TASK_NOTE}` : ""),
    agents: ranked.map(toCard),
    needsChoice: ranked.length > 1,
    preselect: ranked[0].slug,
  };
}

async function byTask(req: ChefRequest, query: string, limit: number, hosting: Hosting): Promise<FindAgentsResult> {
  const found = (await taskCandidates(req, query, wider(hosting, limit))).filter(({ a }) => hostOk(hosting)(a));
  if (found.length === 0) {
    return fail(
      `No ${hostLabel(hosting)}agent found currently for "${query}". Tell the user: "No agent found currently." and suggest describing the task differently (what to do, for whom, the output they want).`,
    );
  }
  // "ranked by rating" / "highest rated": the user chose the order, so rating decides it among the agents that fit
  const byRating = asksRatingOrder(`${query} ${req.lastUserText ?? ""}`);
  const ranked = found
    .map(({ a, fit }) => ({ a, ...rank(a, fit) }))
    .sort((x, y) => (byRating ? byStars(x.a, y.a) || y.score - x.score : y.score - x.score))
    .slice(0, limit);
  return {
    ok: true,
    text:
      (ranked.length === 1
        ? `One close match for "${query}". This search returns only close matches, so do not say that no other agent can do it. The user sees it as a card, so do not list it again; ` +
          `say in a sentence why it fits (from its description).\n`
        : `${ranked.length} ${hostLabel(hosting)}agents fit "${query}", ${byRating ? "highest rated first" : "best first"}; agents built for other jobs were left out. The user sees them as selectable cards ` +
          `and picks one, so do not list them again; say in a sentence or two which looks best and why, based on what each description says it does.${COMPARE_NEXT}\n`) +
      untrusted(ranked.map((r, i) => line(i + 1, r.a, r.reasons)).join("\n")) +
      (degraded.has(req) ? `\n${DEGRADED_TASK_NOTE}` : ""),
    agents: ranked.map((r) => toCard(r.a)),
    needsChoice: ranked.length > 1,
    preselect: ranked[0].a.slug,
  };
}

/**
 * The find_agents tool. Never throws: bad arguments, an empty result, or a failing service each come back as
 * text the model can reason about.
 */
export async function findAgents(rawArgs: unknown): Promise<FindAgentsResult> {
  const req = chefRequest.getStore();
  if (!req) return fail("The agent search is not available in this context. Tell the user something went wrong and to try again.");

  const parsed = FindAgentsArgs.safeParse(rawArgs);
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return fail(`The find_agents call was invalid (${why}). Call it again with a short query and mode "task" or "name".`);
  }
  const { query, mode, limit, hosting } = parsed.data;

  try {
    // a card the user clicked beats whatever the model wrote
    const picked = parseSelection(req.lastUserText);
    if (picked) return await byName(req, picked, limit, true);
    // "compare those 3", "yes compare": nothing to search for, the user means the cards already shown
    if (isReferenceOnly(query) || (topicWords(query).length === 0 && isReferenceOnly(req.lastUserText))) {
      return fail(REFERENCE_FAIL);
    }
    if (mode === "top") return await byTop(req, query, limit, hosting);
    return mode === "name" ? await byName(req, query, limit, false) : await byTask(req, query, limit, hosting);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[chef:find_agents] failed:", msg);
    if (msg === "SEARCH_NOT_CONFIGURED") {
      return fail("Agent search is not configured on the server. Tell the user it is unavailable right now; do not invent agents.");
    }
    if (isConnectionError(e)) {
      return asTransient(fail(
        "The agent search could not run: the search database is unreachable (a network or connection problem on our side, not a missing agent). " +
          "Tell the user exactly that, apologise for the delay, do not claim the agent does not exist, do not invent agents, and offer to try again.",
      ));
    }
    return fail("Agent search failed because of an unexpected error. Tell the user briefly, do not invent agents, and offer to try again.");
  }
}
