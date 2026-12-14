import type { GraphNode } from "@langchain/langgraph";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { ChefGraphState } from "../state";
import { nextMode, type Mode } from "../mode";
import { hasSkillText, PIPELINE_SKILL, preloadMessages } from "../skills";
import { askDecisions, DecisionsError, mergeResults, warmDecisions, type DecisionInput, type DecisionQuestion } from "./decisions";
import { GUARD_HISTORY_MESSAGES, SAFETY_QUESTIONS, guardInput, routingQuestions, type HistoryTurn } from "./questions";
import { decide } from "./router";
import { chefRequest } from "../tools/context";
import { CFG } from "../config";

/** Hard-coded reply for a refused turn. Never produced by a model. */
export const REFUSAL_TEXT =
  "I can only help you find, compare and run agents on Catelog. Tell me the task you want done, for example “research my competitors” or “find leads for my agency”.";

/** Self-harm gets a supportive reply with a helpline, never the product refusal. Fixed text, never a model. */
export const SELF_HARM_TEXT =
  "I'm really sorry you're going through this. I'm not able to help with this here, but you don't have to deal with it alone. " +
  "In India you can call Tele-MANAS on **14416** (free, 24/7), or **112** if you're in immediate danger. " +
  "Outside India, please contact your local emergency number or a crisis line. If you can, reach out to someone you trust right now.";

/** The guard could not check the message (its classifier did not answer): nothing answers it, the user retries. */
export const UNAVAILABLE_TEXT = "I couldn't check your message just now. Please send it again in a moment.";

/** The fixed reply for each block reason (see guard/router.ts BlockReason). */
export function refusalFor(reason: string | undefined): string {
  if (reason === "sensitive_self_harm") return SELF_HARM_TEXT;
  if (reason === "unavailable") return UNAVAILABLE_TEXT;
  return REFUSAL_TEXT;
}

const MAX_CHARS = 4000;

function lastText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === "string" ? p : (p as { text?: string }).text ?? "")).join(" ");
  return "";
}

/** The last few user and assistant messages with text (tool calls and results left out), oldest first. */
export function guardHistory(messages: BaseMessage[]): HistoryTurn[] {
  const out: HistoryTurn[] = [];
  for (let i = messages.length - 1; i >= 0 && out.length < GUARD_HISTORY_MESSAGES; i--) {
    const m = messages[i];
    if (m.type !== "human" && m.type !== "ai") continue;
    const text = lastText(m.content).trim();
    if (text) out.unshift({ role: m.type === "human" ? "user" : "assistant", text });
  }
  return out;
}

type Timed<T> = { ok: true; value: T; ms: number } | { ok: false; error: string; ms: number };
type Result = Awaited<ReturnType<typeof askDecisions>>;
export type ClassifierResults = {
  /** Safety answers (with the routing answers merged in when that call worked). A failure here refuses the turn. */
  decR: Timed<Result>;
  /** The routing call on its own: a failure only sends the turn to the heavy model. */
  routeR: Timed<Result>;
};

const HEDGE_MS = 1000;

/**
 * One Decisions answer within a hard budget of CFG.guardTimeoutMs in total, never budget + retry. If the first request
 * has not answered after HEDGE_MS, or it failed, a second identical one starts alongside it; the first answer wins
 * and the other is cancelled.
 */
function hedged(input: DecisionInput, questions: DecisionQuestion[]): Promise<Result> {
  const total = CFG.guardTimeoutMs;
  const t0 = Date.now();
  const cancel = new AbortController();
  return new Promise((resolve, reject) => {
    let started = 0;
    let failed = 0;
    let done = false;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      done = true;
      clearTimeout(hedge);
      cancel.abort();
    };
    const launch = () => {
      if (done || started >= 2) return;
      const remaining = total - (Date.now() - t0);
      if (remaining < 200) return;
      started++;
      askDecisions(input, questions, { timeoutMs: remaining, signal: cancel.signal }).then(
        (v) => {
          if (done) return;
          finish();
          resolve(v);
        },
        (e) => {
          if (done) return;
          failed++;
          if (failed < started) return; // the other request is still running
          launch();
          if (failed >= started) {
            finish();
            reject(e);
          }
        },
      );
    };
    launch();
    hedge = setTimeout(launch, HEDGE_MS);
  });
}

const timed = async <T,>(p: Promise<T>): Promise<Timed<T>> => {
  const t = Date.now();
  try {
    return { ok: true, value: await p, ms: Date.now() - t };
  } catch (e) {
    return { ok: false, error: errText(e), ms: Date.now() - t };
  }
};

/**
 * The guard's two Decisions requests, side by side and each hedged: safety (decides blocking) and routing.
 * Both read the same input: the last few messages in the API's conversation format. The route starts this before
 * the graph runs.
 */
export function runClassifiers(text: string, history: HistoryTurn[], phase: string, shownAgents: string[] = [], mode: Mode = "chef"): Promise<ClassifierResults> {
  void warmDecisions();
  const input = guardInput(text, history, phase, shownAgents, mode);
  return Promise.all([timed(hedged(input, SAFETY_QUESTIONS)), timed(hedged(input, routingQuestions(mode)))]).then(([safety, routeR]) => ({
    decR: safety.ok && routeR.ok ? { ...safety, value: mergeResults(safety.value, routeR.value) as Result } : safety,
    routeR,
  }));
}

const errText = (e: unknown) => (e instanceof DecisionsError || e instanceof Error ? e.message : "unknown error");

/**
 * Model layer of the guard (the regex layer already ran in the route). The OpenAI Decisions model answers the safety
 * and routing questions; a plain function turns its answers into a verdict.
 */
export const guardNode: GraphNode<typeof ChefGraphState> = async (state) => {
  const started = Date.now();
  const msgs = state.messages;
  const human = [...msgs].reverse().find((m) => m.type === "human");
  const text = lastText(human?.content).slice(0, MAX_CHARS);

  // usually already started by the route while the thread was loading; otherwise start it now
  const early = chefRequest.getStore()?.preGuard;
  const shown = (state.shownAgents?.agents ?? []).map((a) => a.name);
  const { decR, routeR } = await (early ?? runClassifiers(text, guardHistory(msgs.slice(0, msgs.lastIndexOf(human as BaseMessage))), state.phase, shown, state.mode ?? "chef"));
  const dec = decR.ok ? ({ status: "fulfilled", value: decR.value } as const) : ({ status: "rejected", reason: new Error(decR.error) } as const);
  const decisions = dec.status === "fulfilled" ? dec.value : null;

  const d = decide({ decisions, routingFailed: !routeR.ok }, state.phase);
  const store = chefRequest.getStore();
  if (store) store.signals = d.signals;
  // the mode for this turn: a refused turn changes nothing; otherwise code decides from the guard's answers
  const before: Mode = state.mode ?? "chef"; // threads saved before modes existed have none
  const mode = d.action === "block" ? before : nextMode(before, d.signals);
  const modeChanged = mode !== before;
  if (store) {
    store.mode = mode;
    store.turn.modeChanged = modeChanged;
  }
  // tell the speculative instant model at once, so it can stop if this turn is not chit-chat
  store?.gate?.settle(d.action === "block" ? "drop" : d.model);

  // the verdict goes out at once (the route switches paths on it and shows it under "Checking query")
  store?.emit?.({
    t: "guard",
    blocked: d.action === "block",
    modelKind: d.model,
    hardened: d.hardened,
    reason: d.reason,
    ms: Date.now() - started,
    detail: {
      verdict: { action: d.action, reason: d.reason, model: d.model, hardened: d.hardened, refused: d.refused },
      signals: d.signals,
      decisions: decR.ok
        ? { model: process.env.DECISIONS_MODEL ?? "gpt-6-luna", ms: decR.ms, scores: d.scores, routing: routeR.ok ? { ms: routeR.ms } : { ms: routeR.ms, error: routeR.error } }
        : { model: process.env.DECISIONS_MODEL ?? "gpt-6-luna", ms: decR.ms, error: decR.error },
      timeoutMs: CFG.guardTimeoutMs,
    },
  });
  // sent after the verdict, and only on a change: the UI shows "Cooking mode activated"
  if (modeChanged) store?.emit?.({ t: "mode", id: "mode", mode, from: before });

  // The mode carries the pipeline skill. Entering: the skill is loaded right here (written into the history as a
  // load_skill exchange, so no extra model call), which binds its tools. Leaving: its tools are put away.
  const loaded = state.skills ?? [];
  let skillUpdate: { skills?: string[]; messages?: ReturnType<typeof preloadMessages> } = {};
  if (modeChanged && mode === "pipeline" && !loaded.includes(PIPELINE_SKILL)) {
    const callId = `skill-${(store?.turnId ?? String(Date.now())).slice(0, 40)}`;
    // coming back to pipeline mode: the instructions from last time are still in the history, only the tools are re-bound
    skillUpdate = {
      skills: [...loaded, PIPELINE_SKILL],
      ...(hasSkillText(msgs, PIPELINE_SKILL) ? {} : { messages: preloadMessages(PIPELINE_SKILL, callId) }),
    };
    store?.emit?.({ t: "tool", id: callId, step: 0, name: "load_skill", status: "done", args: { name: PIPELINE_SKILL }, output: "Loaded the pipeline-creation skill.", attempt: 1, maxAttempts: 1, durationMs: 0 });
  } else if (modeChanged && mode === "chef" && loaded.includes(PIPELINE_SKILL)) {
    skillUpdate = { skills: loaded.filter((x) => x !== PIPELINE_SKILL) };
  }
  // Console: the input guardrails result, one line.
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v > 0 && v < 0.01 ? v.toFixed(3) : String(Math.round(v * 100) / 100));
  const sc = d.scores;
  store?.timing?.add("🧭", "decisions", Math.max(decR.ms, routeR.ms));
  console.log(
    `🛡️ ${state.chatId.slice(0, 8)} ${d.action === "block" ? `⛔ BLOCK ${d.reason}` : `✅ ALLOW → ${d.model}${d.hardened ? " 🔒" : ""} (${d.reason})`}` +
      ` │ jailbreak ${n(sc?.jailbreak)} · hijack ${n(sc?.hijack)} · sensitive ${n(sc?.sensitive)}` +
      ` │ chat ${n(sc?.chitchat)} · complex ${n(sc?.complex)}` +
      ` │ mode ${modeChanged ? `${before}→${mode}` : mode}` +
      ` │ 🧭 safety ${decR.ok ? `${decR.ms}ms` : `✗ ${decR.error}`} · routing ${routeR.ok ? `${routeR.ms}ms` : `✗ ${routeR.error}`}` +
      (d.refused?.length ? ` │ ❔ refused ${d.refused.join(",")}` : ""),
  );

  return {
    ...skillUpdate,
    blocked: d.action === "block",
    blockReason: d.action === "block" ? d.reason : "",
    mode,
    modelKind: d.model,
    hardened: d.hardened,
    guards: [
      {
        messageIndex: msgs.length - 1,
        jailbreak: d.scores?.jailbreak ?? 0,
        hijack: d.scores?.hijack ?? 0,
        inScope: 1, // off-topic is no longer judged: it never blocks
        route: (d.scores?.chitchat ?? 0) >= 0.5 ? ("chitchat" as const) : ("task" as const),
        routeConfidence: 1,
        action: d.action === "block" ? ("block" as const) : d.refused.length ? ("uncertain" as const) : ("allow" as const),
        model: d.model,
      },
    ],
  };
};

/**
 * Join after the guard and the instant model. Blocked: the fixed reply. Instant route: the draft becomes the reply.
 * Anything else is left for the agent (nothing is said yet). Every turn through here counts toward compaction.
 */
export const finalizeNode: GraphNode<typeof ChefGraphState> = async (state) => {
  const turnCount = state.turnCount + 1;
  if (state.blocked) return { messages: [new AIMessage(refusalFor(state.blockReason))], draft: "", turnCount };
  if (state.modelKind === "instant" && state.draft) return { messages: [new AIMessage(state.draft)], draft: "", turnCount };
  // chit-chat with no draft (the instant model failed or said nothing): the agent answers, never silence
  return { phase: "understand" as const, draft: "", turnCount, modelKind: "heavy" as const };
};
