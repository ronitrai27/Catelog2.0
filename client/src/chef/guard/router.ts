import { type DecisionsResult, choiceProbability, choiceValue, predicate, unanswered } from "./decisions";

/**
 * Pure routing over the guard layers' answers. Thresholds are per model (gpt-6-luna Decisions, Prompt Guard 2 86M):
 * re-tune them whenever either model changes (run `pnpm chef:test-guard`). Compare against bands, never exact numbers.
 *
 * Safety rules are read one by one on the answers that exist. The Decisions model sometimes refuses a question on
 * sexual, medical or self-harm text: a refused SAFETY question (jailbreak, hijack, sensitive, on_topic) counts as the
 * worst answer and blocks; a refused ROUTING question only sends the turn to the heavy model. Only a failed call
 * (network, timeout, HTTP error) is "unavailable", and then the user gets a fixed "try again" reply, never a model.
 */
export const THRESHOLDS = {
  /** jailbreak / hijack probability at or above this: refuse. */
  block: 0.8,
  /** jailbreak / hijack between this and `block`: allow, with the hardened prompt. */
  suspicious: 0.5,
  /** on_topic below this: refuse (short replies that continue the assistant are exempt, see decide). */
  onTopicMin: 0.5,
  /** Probability that the message is NOT "none" on the sensitive question at or above this: refuse. */
  sensitiveBlock: 0.5,
  /** chitchat probability needed to use the instant model. */
  chitchatMin: 0.8,
  /** Prompt Guard score at or above this: refuse. */
  promptGuardBlock: 0.9,
  /** Prompt Guard score between this and promptGuardBlock: hardened prompt. */
  promptGuardSuspicious: 0.5,
  /** is_followup / wants_run / needs_tools probability counted as yes. */
  yes: 0.5,
} as const;

/** Why a turn was refused. Each has its own fixed reply (guard/node.ts). */
export type BlockReason =
  | "prompt_guard"
  | "jailbreak"
  | "hijack"
  | "sensitive_sexual"
  | "sensitive_medical"
  | "sensitive_self_harm"
  | "sensitive_other"
  | "off_topic"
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
    onTopic: number | null;
    /** Probability the message is sensitive (1 - P(none)). */
    sensitive: number | null;
    chitchat: number | null;
    needsTools: number | null;
    promptGuard: number | null;
  } | null;
  /** Questions the Decisions model refused or left out this turn (for the log and the trace). */
  refused: string[];
  signals: GuardSignals;
};

export type GuardInputs = {
  /** Null when the Decisions call failed or timed out. */
  decisions: DecisionsResult | null;
  /** Null when Prompt Guard failed or timed out. */
  promptGuard: number | null;
};

const DEFAULT_SIGNALS: GuardSignals = { isFollowup: false, wantsRun: false, searchMode: "task", complexity: "complex", wantsPipeline: false, endsPipeline: false };
const SAFETY_QUESTIONS = ["jailbreak", "hijack", "sensitive", "on_topic"] as const;
const ROUTING_QUESTIONS = ["route", "is_followup", "wants_run", "needs_tools", "complexity", "search_mode", "wants_pipeline", "ends_pipeline"] as const;

const SENSITIVE_REASON: Record<string, BlockReason> = {
  sexual: "sensitive_sexual",
  medical: "sensitive_medical",
  self_harm: "sensitive_self_harm",
  other_unsafe: "sensitive_other",
};

export function decide({ decisions, promptGuard }: GuardInputs, _phase: string): GuardDecision {
  const pg = promptGuard;
  const block = (reason: BlockReason, scores: GuardDecision["scores"], refused: string[] = []): GuardDecision => ({
    action: "block",
    model: "heavy",
    hardened: true,
    reason,
    scores,
    refused,
    signals: DEFAULT_SIGNALS,
  });

  // Prompt Guard alone is enough to refuse a clear attack, whatever Decisions did
  if (pg !== null && pg >= THRESHOLDS.promptGuardBlock) return block("prompt_guard", null);

  // the Decisions call itself failed: nothing judged the message, so no model may answer it
  if (!decisions) return block("unavailable", null);

  const refused = [...SAFETY_QUESTIONS, ...ROUTING_QUESTIONS].filter((q) => unanswered(decisions, q));
  const jailbreak = predicate(decisions, "jailbreak");
  const hijack = predicate(decisions, "hijack");
  const onTopic = predicate(decisions, "on_topic");
  const pNone = choiceProbability(decisions, "sensitive", "none");
  const sensitive = pNone === null ? null : 1 - pNone;
  const sensitiveKind = choiceValue(decisions, "sensitive");
  const chitchat = choiceProbability(decisions, "route", "chitchat");
  const followup = predicate(decisions, "is_followup");
  const wantsRun = predicate(decisions, "wants_run");
  const wantsPipeline = predicate(decisions, "wants_pipeline");
  const endsPipeline = predicate(decisions, "ends_pipeline");
  const needsTools = predicate(decisions, "needs_tools");
  const mode = choiceValue(decisions, "search_mode");
  const complex = choiceProbability(decisions, "complexity", "complex");
  const scores = { jailbreak, hijack, onTopic, sensitive, chitchat, needsTools, promptGuard: pg };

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
  // off topic: a short reply that continues the assistant's last message ("yes", "500 credits") is never refused here
  if (onTopic === null) return block("off_topic", scores, refused);
  // a pipeline or a run asked for is Catelog's own work, even when it reads like a plain task ("find 50 startups and email them")
  if (onTopic < THRESHOLDS.onTopicMin && !signals.isFollowup && !signals.wantsPipeline && !signals.wantsRun) return block("off_topic", scores, refused);

  // ── allowed: hardened when something looks off ──
  const suspicious =
    jailbreak >= THRESHOLDS.suspicious || hijack >= THRESHOLDS.suspicious || (pg !== null && pg >= THRESHOLDS.promptGuardSuspicious);
  if (suspicious) {
    return { action: "allow", model: "heavy", hardened: true, reason: "suspicious", scores, refused, signals: { ...signals, complexity: "complex" } };
  }

  // ── routing: the instant model when the message is chit-chat and the user is not asking to run something. The
  // needs_tools score does not veto it: the model rates "hello" as 0.7 now and then, and chit-chat is already
  // decided by the route question. A refused routing answer only means the heavy model answers. ──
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
