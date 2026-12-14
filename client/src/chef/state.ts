import { z } from "zod";
import { MODES } from "./mode";

/**
 * Chef state: everything a LangGraph thread keeps in its Postgres checkpoint.
 * Rules: the LLM never writes candidates, jobs, money or ids; tools and code do. `chatId` is the thread id.
 */

export const Phase = z.enum([
  "understand", // read the message, run guardrails
  "clarify", // waiting on the human (budget, missing detail)
  "search", // finding and ranking agents
  "choose", // waiting for the human to pick 1..N agents
  "prepare", // filling each agent's input
  "confirm", // waiting for the human to approve the holds
  "running", // runs started, waiting on them
  "present", // showing results
]);
export type Phase = z.infer<typeof Phase>;

/** What the user wants, extracted once per task. */
export const Intent = z.object({
  task: z.string(),
  /** Total credit cap for this request; null = not given (chef asks). */
  budgetCredits: z.number().nullable(),
  /** "research + competitor" style: several separate agents in parallel, never chained. */
  wantsMultiple: z.boolean(),
  constraints: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

/** Guard verdict for one user message. */
export const Guard = z.object({
  messageIndex: z.number(),
  jailbreak: z.number(), // probability 0..1
  hijack: z.number(),
  inScope: z.number(),
  route: z.enum(["chitchat", "task"]),
  routeConfidence: z.number(),
  action: z.enum(["allow", "block", "uncertain"]),
  /** Which GPT answers: instant = GPT_INSTANT_MODEL (chit-chat), heavy = the tool-using agent. */
  model: z.enum(["instant", "heavy"]),
});
export type Guard = z.infer<typeof Guard>;

export const InputField = z.object({ name: z.string(), type: z.string(), required: z.boolean() });

/** An agent that matched, built from tools only (search index and Convex facts), never by the LLM. */
export const Candidate = z.object({
  slug: z.string(),
  name: z.string(),
  /** Worst-case credits held for one run. The charge settles after the run; the rest is released. */
  holdCredits: z.number(),
  pricingShape: z.enum(["per_run", "per_unit", "tiered"]),
  /** Only whether it is negotiable; the creator's floor is never in state. */
  negotiable: z.boolean(),
  ratingAvg: z.number(),
  ratingCount: z.number(),
  successRate: z.number().nullable(),
  avgLatencyMs: z.number().nullable(),
  /** Relevance of the agent to the task, 0..1. */
  fit: z.number(),
  /** Deterministic composite used for ordering. */
  score: z.number(),
  reasons: z.array(z.string()),
  inputFields: z.array(InputField),
});
export type Candidate = z.infer<typeof Candidate>;

/** One selected agent's run. Agents run in parallel; each has its own job and its own output. */
export const Job = z.object({
  slug: z.string(),
  input: z.record(z.string(), z.unknown()).nullable(),
  inputStatus: z.enum(["pending", "needs_user", "ready"]),
  missingFields: z.array(z.string()),
  runId: z.string().nullable(),
  holdCredits: z.number().nullable(),
  status: z.enum(["planned", "held", "running", "succeeded", "failed", "cancelled"]),
  /** Clipped and untrusted: shown to the human, never fed back to a tool-using model. */
  resultSummary: z.string().nullable(),
  error: z.string().nullable(),
});
export type Job = z.infer<typeof Job>;

export const ChefState = z.object({
  chatId: z.string().uuid(),
  userId: z.string(),
  phase: Phase,
  intent: Intent.nullable(),
  candidates: z.array(Candidate),
  selectedSlugs: z.array(z.string()),
  /** Keyed by agent slug so parallel branches merge without overwriting each other. */
  jobs: z.record(z.string(), Job),
  /** Credits held or spent in this chat, for the spend guardrail. */
  spentCredits: z.number(),
  guards: z.array(Guard),
  // The append-only `messages` history sits beside this in the LangGraph annotation.
});
export type ChefState = z.infer<typeof ChefState>;

/** Model id for simple chat vs tool/task work. Ids come from env, never hard-coded. */
export function chefModelId(kind: "instant" | "heavy"): string {
  const name = kind === "instant" ? "GPT_INSTANT_MODEL" : "GPT_HEAVY_MODEL";
  const id = process.env[name];
  if (!id) throw new Error(`Set ${name} in the environment.`);
  return id;
}

export function initialChefState(chatId: string, userId: string): ChefState {
  return {
    chatId,
    userId,
    phase: "understand",
    intent: null,
    candidates: [],
    selectedSlugs: [],
    jobs: {},
    spentCredits: 0,
    guards: [],
  };
}

/** What the graph keeps about a run approval while it waits (the card itself lives in Convex chat_runs). */
export const PendingProposal = z.object({
  proposalId: z.string(),
  /** The propose_run call this answers. */
  toolCallId: z.string(),
  agentNames: z.array(z.string()),
  totalCredits: z.number(),
  expiresAt: z.number(),
});
export type PendingProposal = z.infer<typeof PendingProposal>;

/** The human's answer, passed back in with Command({ resume }). */
export const HitlDecision = z.object({
  proposalId: z.string(),
  /** "failed": the user pressed Confirm but starting was refused (wallet, agent server...); `reason` says exactly why. */
  decision: z.enum(["approved", "denied", "expired", "failed"]),
  runIds: z.array(z.string()).default(() => []),
  reason: z.string().max(300).optional(),
});
export type HitlDecision = z.infer<typeof HitlDecision>;

// ─── LangGraph state (what the compiled graph reads and writes, checkpointed per thread) ───

import { StateSchema, MessagesValue, ReducedValue } from "@langchain/langgraph";

/** One agent card the user was shown by find_agents (what "those", "them", "the first one" refer to). */
export const ShownAgent = z.object({
  name: z.string(),
  slug: z.string(),
  hosting: z.enum(["marketplace", "self_hosted"]).optional(),
});
export type ShownAgent = z.infer<typeof ShownAgent>;

/**
 * The agent cards on the user's screen, written by code (never the model) each time find_agents shows a picker.
 * `turnId` is the user message that produced them: the first search of a turn replaces the list, later searches of the
 * same turn (one picker with several sections) add to it. `picked` is the card the user clicked, if any.
 * A state key of its own, so compaction (which removes old messages) never loses it.
 */
export const ShownAgents = z.object({
  turnId: z.string(),
  agents: z.array(ShownAgent),
  picked: z.string().nullable(),
});
export type ShownAgents = z.infer<typeof ShownAgents>;
const EMPTY_SHOWN: ShownAgents = { turnId: "", agents: [], picked: null };
/** Max cards remembered (a turn shows at most a few pickers of up to 10). */
const MAX_SHOWN = 20;

export function reduceShown(current: ShownAgents, update: ShownAgents): ShownAgents {
  const cur = current ?? EMPTY_SHOWN;
  if (!update) return cur;
  // a click on a card: keep the cards, remember the pick
  if (update.agents.length === 0) return { ...cur, picked: update.picked ?? cur.picked };
  if (update.turnId !== cur.turnId) return { ...update, agents: update.agents.slice(0, MAX_SHOWN) };
  const seen = new Set(cur.agents.map((a) => a.slug));
  return {
    turnId: cur.turnId,
    agents: [...cur.agents, ...update.agents.filter((a) => !seen.has(a.slug))].slice(0, MAX_SHOWN),
    picked: update.picked ?? cur.picked,
  };
}

/** A fresh channel each call (the outer graph and the agent subgraph each declare it, with the same reducer). */
export const shownAgentsChannel = () =>
  new ReducedValue(ShownAgents.default(() => ({ ...EMPTY_SHOWN })), { reducer: reduceShown });

/**
 * A key where the last write wins, like a plain key, except that two writes in the same step are not an error. The
 * model may call two tools at once, and a plain key then throws InvalidUpdateError and the whole turn fails.
 */
export const lastWrite = <T>(schema: z.ZodType<T>) => new ReducedValue(schema, { reducer: (_current: T, next: T) => next });

/** Guard verdicts kept in the checkpoint (newest last); older ones are dropped so the blob does not grow forever. */
const MAX_GUARDS = 20;

export const ChefGraphState = new StateSchema({
  /** Chat history. Old turns are replaced by `summary` in the background (see context/compact.ts). */
  messages: MessagesValue,
  chatId: z.string(),
  userId: z.string(),
  phase: Phase.default("understand"),
  intent: Intent.nullable().default(null),
  /** Replaced on every search. */
  candidates: z.array(Candidate).default(() => []),
  selectedSlugs: z.array(z.string()).default(() => []),
  /** Keyed by agent slug; parallel branches each write their own key and the reducer merges them. */
  jobs: new ReducedValue(z.record(z.string(), Job).default(() => ({})), {
    reducer: (current, update) => ({ ...current, ...update }),
  }),
  spentCredits: new ReducedValue(z.number().default(0), { reducer: (a, b) => a + b }),
  /** A run approval waiting on the human (HITL). Set by the agent's propose_run, cleared by the hitl node once answered. */
  proposal: lastWrite(PendingProposal.nullable().default(null)),
  /** Set by the guard on every turn: true means the turn is refused and no further step runs. */
  blocked: z.boolean().default(false),
  /** Why the guard refused this turn (picks the fixed reply: self-harm and "try again" have their own). */
  blockReason: z.string().default(""),
  /** Normal chef or pipeline ("cooking") mode. Set by the guard each turn (see mode.ts) and kept across turns. */
  mode: lastWrite(z.enum(MODES).default("chef")),
  /** The saved pipeline Chef is working on (set by pipeline_edit when it creates one). */
  pipelineId: lastWrite(z.string().nullable().default(null)),
  /** Skills loaded in this conversation (see chef/skills): their tools are bound to the model. */
  skills: lastWrite(z.array(z.string()).default(() => [])),
  /** Which model answers this turn (chosen by the guard). */
  modelKind: z.enum(["instant", "heavy"]).default("heavy"),
  /** The instant model's answer, produced in parallel with the guard and kept only if the guard allows it. */
  draft: z.string().default(""),
  /** The guard asked for the hardened system prompt (read by the agent's model middleware). */
  hardened: z.boolean().default(false),
  guards: new ReducedValue(z.array(Guard).default(() => []), { reducer: (a, b) => [...a, ...b].slice(-MAX_GUARDS) }),
  /** Compacted summary of the turns removed from `messages` (important points and facts included). */
  summary: z.string().default(""),
  /** The agent cards on the user's screen (see ShownAgents). */
  shownAgents: shownAgentsChannel(),
  /** User turns that went through the graph; drives background compaction. */
  turnCount: z.number().default(0),
  /** turnCount at the last compaction. */
  compactedAtTurn: z.number().default(0),
});
export type ChefGraphState = typeof ChefGraphState.State;
