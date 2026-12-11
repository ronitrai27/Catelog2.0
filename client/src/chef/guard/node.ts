import type { GraphNode } from "@langchain/langgraph";
import { AIMessage } from "@langchain/core/messages";
import { ChefGraphState } from "../state";
import { nextMode, type Mode } from "../mode";
import { PIPELINE_SKILL, preloadMessages } from "../skills";
import { askDecisions, DecisionsError } from "./decisions";
import { GUARD_QUESTIONS, guardInput } from "./questions";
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
// Timeouts come from CFG (env): each classifier gets CHEF_GUARD_TIMEOUT_MS and run side by side, so the worst case is
// one timeout, not two. A failed Decisions call is tried once more (CHEF_GUARD_RETRY_TIMEOUT_MS): a failure after that
// means the turn is refused.

function lastText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === "string" ? p : (p as { text?: string }).text ?? "")).join(" ");
  return "";
}

type Timed<T> = { ok: true; value: T; ms: number } | { ok: false; error: string; ms: number };
export type ClassifierResults = {
  decR: Timed<Awaited<ReturnType<typeof askDecisions>>>;
};

const HEDGE_MS = 1200;

/**
 * One Decisions answer within a hard budget of CFG.guardTimeoutMs in total (never budget + retry). If the first request
 * has not answered after HEDGE_MS, or it failed, a second identical one is started alongside it; the first answer wins.
 */
function hedgedDecisions(input: string): Promise<Awaited<ReturnType<typeof askDecisions>>> {
  const total = CFG.guardTimeoutMs;
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    let started = 0;
    let failed = 0;
    let done = false;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const launch = () => {
      if (done || started >= 2) return;
      started++;
      const remaining = Math.max(300, total - (Date.now() - t0));
      askDecisions(input, GUARD_QUESTIONS, { timeoutMs: remaining }).then(
        (v) => {
          done = true;
          clearTimeout(hedge);
          resolve(v);
        },
        (e) => {
          failed++;
          if (done || failed < started) return;
          if (started < 2 && Date.now() - t0 < total - 300) launch();
          else {
            done = true;
            clearTimeout(hedge);
            reject(e);
          }
        },
      );
    };
    launch();
    hedge = setTimeout(launch, HEDGE_MS);
  });
}

/** The Decisions classifier, with a hedged second request. The route starts this before the graph runs. */
export function runClassifiers(text: string, lastAssistant: string, phase: string, shownAgents: string[] = [], mode: Mode = "chef"): Promise<ClassifierResults> {
  const timed = async <T>(p: Promise<T>): Promise<Timed<T>> => {
    const t = Date.now();
    try {
      return { ok: true, value: await p, ms: Date.now() - t };
    } catch (e) {
      return { ok: false, error: errText(e), ms: Date.now() - t };
    }
  };
  return timed(
    (async () => {
      const input = guardInput(text, lastAssistant, phase, shownAgents, mode);
      return hedgedDecisions(input);
    })(),
  ).then((decR) => ({ decR }));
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
  const lastAssistant = [...msgs].reverse().find((m) => m.type === "ai");
  const text = lastText(human?.content).slice(0, MAX_CHARS);

  // usually already started by the route while the thread was loading; otherwise start it now
  const early = chefRequest.getStore()?.preGuard;
  const shown = (state.shownAgents?.agents ?? []).map((a) => a.name);
  const { decR } = await (early ?? runClassifiers(text, lastText(lastAssistant?.content).slice(-1500), state.phase, shown, state.mode ?? "chef"));
  const dec = decR.ok ? ({ status: "fulfilled", value: decR.value } as const) : ({ status: "rejected", reason: new Error(decR.error) } as const);
  const decisions = dec.status === "fulfilled" ? dec.value : null;

  const d = decide({ decisions }, state.phase);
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
        ? { model: process.env.DECISIONS_MODEL ?? "gpt-6-luna", ms: decR.ms, scores: d.scores }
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
    skillUpdate = { skills: [...loaded, PIPELINE_SKILL], messages: preloadMessages(PIPELINE_SKILL, callId) };
    store?.emit?.({ t: "tool", id: callId, step: 0, name: "load_skill", status: "done", args: { name: PIPELINE_SKILL }, output: "Loaded the pipeline-creation skill.", attempt: 1, maxAttempts: 1, durationMs: 0 });
  } else if (modeChanged && mode === "chef" && loaded.includes(PIPELINE_SKILL)) {
    skillUpdate = { skills: loaded.filter((x) => x !== PIPELINE_SKILL) };
  }
  // Console: the input guardrails result, one line.
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v > 0 && v < 0.01 ? v.toFixed(3) : String(Math.round(v * 100) / 100));
  const sc = d.scores;
  store?.timing?.add("🧭", "decisions", decR.ms);
  console.log(
    `🛡️ ${state.chatId.slice(0, 8)} ${d.action === "block" ? `⛔ BLOCK ${d.reason}` : `✅ ALLOW → ${d.model}${d.hardened ? " 🔒" : ""} (${d.reason})`}` +
      ` │ jailbreak ${n(sc?.jailbreak)} · hijack ${n(sc?.hijack)} · topic ${n(sc?.onTopic)} · sensitive ${n(sc?.sensitive)}` +
      ` │ chat ${n(sc?.chitchat)} · tools ${n(sc?.needsTools)}` +
      ` │ mode ${modeChanged ? `${before}→${mode}` : mode}` +
      ` │ 🧭 ${decR.ok ? `${decR.ms}ms` : `✗ ${decR.error}`}` +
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
        inScope: d.scores?.onTopic ?? 0,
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
  return { phase: "understand" as const, draft: "", turnCount };
};
