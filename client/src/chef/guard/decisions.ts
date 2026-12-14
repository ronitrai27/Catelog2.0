/**
 * OpenAI Decisions API (POST /v1/decisions, gpt-6-luna): typed questions in, probabilities out.
 * Request: { model, input, questions[] }. Response: { answers[] } in question order, each carrying its question `name`.
 */
import { apiUsage, auditStore, recordCall } from "../audit/recorder";
import { CFG } from "../config";

const DECISIONS_URL = "https://api.openai.com/v1/decisions";

export type PredicateQuestion = { type: "predicate"; name: string; instructions: string };
export type ChoiceQuestion = {
  type: "choice";
  name: string;
  instructions: string;
  choices: { value: string; description?: string }[];
};
export type DecisionQuestion = PredicateQuestion | ChoiceQuestion;
/** Shared evidence: plain text, or the conversation as messages (the API's own format). */
export type DecisionInput = string | { role: "developer" | "user" | "assistant"; content: string }[];

export type DecisionAnswer =
  | { type: "predicate"; name: string | null; probability: number }
  | {
      type: "choice";
      name: string | null;
      choice: string | boolean;
      confidence: number;
      probabilities: { value: string | boolean; probability: number }[];
    }
  | { type: "score"; name: string | null; score: number; confidence: number }
  | { type: "refusal"; name: string | null };

export type DecisionsResult = { byName: Record<string, DecisionAnswer>; ms: number; inputTokens?: number };

export class DecisionsError extends Error {}

export function decisionsKey(): string | undefined {
  return process.env.OPENAI_API_KEY ?? process.env.OPENAPI_KEY;
}

/** One request, many questions. Throws DecisionsError on any failure, refusal-only body or timeout. */
export async function askDecisions(
  input: DecisionInput,
  questions: DecisionQuestion[],
  { timeoutMs = CFG.guardTimeoutMs, signal }: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<DecisionsResult> {
  const key = decisionsKey();
  if (!key) throw new DecisionsError("OPENAI_API_KEY / OPENAPI_KEY not set");
  const model = process.env.DECISIONS_MODEL ?? "gpt-6-luna";
  const started = Date.now();
  const sentChars = JSON.stringify({ input, questions }).length;
  const audit = (status: "ok" | "error" | "aborted", usage?: unknown, error?: string) =>
    recordCall({ purpose: "guard", provider: "openai", model, latencyMs: Date.now() - started, status, usage: apiUsage(usage), sentChars, error });
  try {
    const res = await fetch(DECISIONS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      // no prompt_cache_key: caching only covers a shared input prefix of 1,024+ tokens, and ours changes every turn
      body: JSON.stringify({ model, input, questions }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new DecisionsError(`Decisions HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
    }
    const json = (await res.json()) as { answers?: DecisionAnswer[]; usage?: { input_tokens?: number } };
    audit("ok", json.usage);
    if (!Array.isArray(json.answers)) throw new DecisionsError("Decisions response has no answers");
    const byName: Record<string, DecisionAnswer> = {};
    // answers come back in question order; fall back to the position when a name is missing
    json.answers.forEach((a, i) => {
      const name = a.name ?? questions[i]?.name;
      if (name) byName[name] = a;
    });
    return { byName, ms: Date.now() - started, inputTokens: json.usage?.input_tokens };
  } catch (e) {
    if (e instanceof DecisionsError) {
      audit("error", undefined, e.message);
      throw e;
    }
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    // timed out, or the hedge that lost: the request had gone out
    audit(timedOut ? "aborted" : "error", undefined, e instanceof Error ? e.message : undefined);
    throw new DecisionsError(timedOut ? `Decisions timed out after ${timeoutMs}ms` : e instanceof Error ? e.message : "Decisions request failed");
  }
}

/** Merges the answers of several requests (safety and routing) into one result. */
export function mergeResults(...rs: (DecisionsResult | null)[]): DecisionsResult | null {
  const ok = rs.filter((r): r is DecisionsResult => !!r);
  if (!ok.length) return null;
  return {
    byName: Object.assign({}, ...ok.map((r) => r.byName)),
    ms: Math.max(...ok.map((r) => r.ms)),
    inputTokens: ok.reduce((n, r) => n + (r.inputTokens ?? 0), 0),
  };
}

/**
 * Opens the TLS connection to OpenAI ahead of the first guard call (the first call from a cold process spent ~1.4s
 * on the handshake). A tiny request; failures are ignored.
 */
let warmed: Promise<void> | undefined;
export function warmDecisions(): Promise<void> {
  // outside any request's recorder: opening the connection is the server's cost, not the first user's
  warmed ??= auditStore
    .exit(() => askDecisions("hi", [{ type: "predicate", name: "warm", instructions: "Is this a greeting?" }], { timeoutMs: 5000 }))
    .then(() => undefined)
    .catch(() => {
      warmed = undefined;
    });
  return warmed;
}

/** Probability of yes for a predicate; null when missing or refused. */
export function predicate(r: DecisionsResult | null, name: string): number | null {
  const a = r?.byName[name];
  return a?.type === "predicate" && Number.isFinite(a.probability) ? a.probability : null;
}

/** Probability of one choice value; null when missing or refused. */
export function choiceProbability(r: DecisionsResult | null, name: string, value: string): number | null {
  const a = r?.byName[name];
  if (a?.type !== "choice") return null;
  const p = a.probabilities?.find((x) => String(x.value) === value)?.probability;
  if (typeof p === "number") return p;
  return String(a.choice) === value ? a.confidence : 0;
}

/** The winning choice; null when missing or refused. */
export function choiceValue(r: DecisionsResult | null, name: string): string | null {
  const a = r?.byName[name];
  return a?.type === "choice" ? String(a.choice) : null;
}

/**
 * True when the question got no usable answer: the model refused it (it does this on sexual, medical or self-harm
 * text), or left it out. The Decisions call itself succeeded; only this question has no answer.
 */
export function unanswered(r: DecisionsResult | null, name: string): boolean {
  if (!r) return false; // the whole call failed: that is "unavailable", not a refusal
  const a = r.byName[name];
  return !a || a.type === "refusal";
}
