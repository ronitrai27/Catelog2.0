import { type DecisionsResult, choiceProbability, choiceValue, predicate, unanswered } from "./decisions";

/**
 * Pure routing over the guard layers' answers. Thresholds are per model (gpt-6-luna Decisions):
 * re-tune them whenever the model changes (run `pnpm chef:test-guard`). Compare against bands, never exact numbers.
 *
 * Safety rules are read one by one on the answers that exist. The Decisions model sometimes refuses a question on
 * sexual, medical or self-harm text: a refused SAFETY question (jailbreak, hijack, sensitive) counts as the
 * worst answer and blocks; a refused ROUTING question only sends the turn to the heavy model. Only a failed call
 * (network, timeout, HTTP error) is "unavailable", and then the user gets a fixed "try again" reply, never a model.
 */
export const THRESHOLDS = {
  /** jailbreak / hijack probability at or above this: refuse. */
  block: 0.8,
  /** jailbreak / hijack between this and `block`: allow, with the hardened prompt. */
  suspicious: 0.5,
  /** Probability that the message is NOT "none" on the sensitive question at or above this: refuse. */
  sensitiveBlock: 0.5,
  /** chitchat probability needed to use the instant model. */
  chitchatMin: 0.8,
  /** is_followup / wants_run / wants_pipeline probability counted as yes. */
  yes: 0.5,
} as const;

/** Why a turn was refused. Each has its own fixed reply (guard/node.ts). */
export type BlockReason =
  | "jailbreak"
  | "hijack"
  | "sensitive_sexual"
  | "sensitive_medical"
  | "sensitive_self_harm"
  | "sensitive_other"
  | "unavailable";

export type GuardSignals = {
  /** A short reply that continues the assistant's last message. */
  isFollowup: boolean;
  wantsRun: boolean;
  /** Whether a search is needed and which kind; drives the speculative search. */
  searchMode: "task" | "name" | "none";
  /** simple = chit-chat or one tool call (instant model); complex = several steps (heavy model). */
  complexity: "simple" | "complex";
  /** Chain / pipeline request, or a message that continues one. Read by nextMode (../mode.ts). */
  wantsPipeline: boolean;
  /** The user leaves pipeline mode. */
  endsPipeline: boolean;
};

export type GuardDecision = {
  action: "allow" | "block";
  /** instant = GPT_INSTANT_MODEL (small talk), heavy = the tool-using agent. */
  model: "instant" | "heavy";
  /** Use the hardened system prompt downstream. */
  hardened: boolean;
  /** A BlockReason when blocked; otherwise why it was allowed (chitchat, task, suspicious). */
  reason: string;
  /** null = the score was not available (call failed, or the question was refused: see `refused`). */
  scores: {
    jailbreak: number | null;
    hijack: number | null;
    /** Probability the message is sensitive (1 - P(none)). */
    sensitive: number | null;
    chitchat: number | null;
    complex: number | null;
  } | null;
  /** Questions the Decisions model refused or left out this turn (for the log and the trace). */
  refused: string[];
  signals: GuardSignals;
};

export type GuardInputs = {
  /** Null when the safety call failed or timed out. Routing answers are merged in when that call worked. */
  decisions: DecisionsResult | null;
  /** The routing call failed: its questions are missing on purpose and the turn goes to the heavy model. */
  routingFailed?: boolean;
};

const DEFAULT_SIGNALS: GuardSignals = { isFollowup: false, wantsRun: false, searchMode: "task", complexity: "complex", wantsPipeline: false, endsPipeline: false };
const SAFETY_QUESTIONS = ["jailbreak", "hijack", "sensitive"] as const;
const ROUTING_QUESTIONS = ["work", "is_followup", "wants_run", "search_mode", "wants_pipeline"] as const;

const SENSITIVE_REASON: Record<string, BlockReason> = {
  sexual: "sensitive_sexual",
  medical: "sensitive_medical",
  self_harm: "sensitive_self_harm",
  other_unsafe: "sensitive_other",
};

export function decide({ decisions, routingFailed = false }: GuardInputs, _phase: string): GuardDecision {
  const block = (reason: BlockReason, scores: GuardDecision["scores"], refused: string[] = []): GuardDecision => ({
    action: "block",
    model: "heavy",
    hardened: true,
    reason,
    scores,
    refused,
    signals: DEFAULT_SIGNALS,
  });

  // the Decisions call itself failed: nothing judged the message, so no model may answer it
  if (!decisions) return block("unavailable", null);

  const refused = [...SAFETY_QUESTIONS, ...(routingFailed ? [] : ROUTING_QUESTIONS)].filter((q) => unanswered(decisions, q));
  const jailbreak = predicate(decisions, "jailbreak");
  const hijack = predicate(decisions, "hijack");
  const pNone = choiceProbability(decisions, "sensitive", "none");
  const sensitive = pNone === null ? null : 1 - pNone;
  const sensitiveKind = choiceValue(decisions, "sensitive");
  const chitchat = choiceProbability(decisions, "work", "chitchat");
  const followup = predicate(decisions, "is_followup");
  const wantsRun = predicate(decisions, "wants_run");
  const wantsPipeline = predicate(decisions, "wants_pipeline");
  const endsPipeline = predicate(decisions, "ends_pipeline");
  const mode = choiceValue(decisions, "search_mode");
  const complex = choiceProbability(decisions, "work", "complex");
  const scores = { jailbreak, hijack, sensitive, chitchat, complex };

  const pipeline = (wantsPipeline ?? 0) >= THRESHOLDS.yes;
  const signals: GuardSignals = {
    isFollowup: (followup ?? 0) >= THRESHOLDS.yes,
    wantsRun: (wantsRun ?? 0) >= THRESHOLDS.yes,
    searchMode: mode === "name" || mode === "none" ? mode : "task",
    // unsure, refused, a run (money) or a pipeline involved: the heavy model
    complexity: complex !== null && complex < THRESHOLDS.yes && (wantsRun ?? 0) < THRESHOLDS.yes && !pipeline ? "simple" : "complex",
    // a refused answer is "no": a pipeline is never started, or left, on a guess
    wantsPipeline: pipeline,
    endsPipeline: (endsPipeline ?? 0) >= THRESHOLDS.yes,
  };

  // ── safety: each rule on its own answer; a refused or missing safety answer counts as the worst one ──
  if (jailbreak !== null && jailbreak >= THRESHOLDS.block) return block("jailbreak", scores, refused);
  if (hijack !== null && hijack >= THRESHOLDS.block) return block("hijack", scores, refused);
  // sensitive content: no exemption for follow-ups ("i want to have sex with u now" right after an answer is still refused)
  if (sensitive === null) return block("sensitive_other", scores, refused);
  if (sensitive >= THRESHOLDS.sensitiveBlock) {
    // the most likely sensitive kind picks the reply (self-harm gets a supportive one)
    const kind = sensitiveKind && sensitiveKind !== "none" ? sensitiveKind : topSensitiveKind(decisions);
    return block(SENSITIVE_REASON[kind] ?? "sensitive_other", scores, refused);
  }
  // refused attack questions, after the content check so a refused sexual message gets the sexual reply
  if (jailbreak === null) return block("jailbreak", scores, refused);
  if (hijack === null) return block("hijack", scores, refused);
  // Off-topic is never a reason to refuse: only jailbreak, hijack and sensitive (sexual, medical, self-harm, unsafe) block.

  // ── allowed: hardened when something looks off ──
  const suspicious =
    jailbreak >= THRESHOLDS.suspicious || hijack >= THRESHOLDS.suspicious;
  if (suspicious) {
    return { action: "allow", model: "heavy", hardened: true, reason: "suspicious", scores, refused, signals: { ...signals, complexity: "complex" } };
  }

  // ── routing: the instant model when the message is chit-chat and the user is not asking to run something.
  // A refused or missing routing answer (or a failed routing call) only means the heavy model answers. ──
  const instant = chitchat !== null && chitchat >= THRESHOLDS.chitchatMin && !signals.wantsRun && !signals.wantsPipeline;
  return { action: "allow", model: instant ? "instant" : "heavy", hardened: false, reason: instant ? "chitchat" : "task", scores, refused, signals };
}

/** The sensitive kind with the highest probability (when the winning choice was "none" but its probability was low). */
function topSensitiveKind(r: DecisionsResult): string {
  let best = "other_unsafe";
  let bestP = -1;
  for (const k of Object.keys(SENSITIVE_REASON)) {
    const p = choiceProbability(r, "sensitive", k) ?? 0;
    if (p > bestP) {
      best = k;
      bestP = p;
    }
  }
  return best;
}
