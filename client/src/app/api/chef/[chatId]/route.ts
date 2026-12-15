import { after } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { type BaseMessage, HumanMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { PendingProposal, ShownAgents } from "@/chef/state";
import type { Mode } from "@/chef/mode";
import { z } from "zod";
import { chefAuth, chefRateLimit } from "@/chef/gate";
import { addUsage, budgetFor, isOver } from "@/chef/budget";
import { getChefGraph } from "@/chef/graph";
import { REFUSAL_TEXT, guardHistory, refusalFor, runClassifiers } from "@/chef/guard/node";
import { regexGuard } from "@/chef/guard/regex";
import { maybeCompact, waitForCompaction } from "@/chef/context/compact";
import { auditStore, Recorder, recordEvent, type TurnTokens } from "@/chef/audit/recorder";
import { FAILED_NOTE, saveStoppedTurn, STOPPED_NOTE } from "@/chef/stop";
import { findAgents, isReferenceOnly } from "@/chef/tools/find-agents";
import { CFG } from "@/chef/config";
import { Timing } from "@/chef/timing";
import { takeSlot } from "@/chef/capacity";
import { dropFrom } from "@/chef/rewind";
import { acquireTurn, type TurnLease } from "@/chef/turns";
import { ChatOutbox, type OutMessage } from "@/chef/outbox";
import { parseTestFault } from "@/chef/testing";
import { flushTraces, traceMetadata, tracingCallbacks } from "@/chef/tracing";
import { chefRequest, createGuardGate, type ChefRequest, type HeavyEvent } from "@/chef/tools/context";

export const maxDuration = 300;

/** The first turn a server process answers is slower (connections, compiling): marked so latency can tell them apart. */
const served = globalThis as unknown as { __chefWarm?: boolean };

const TextBody = z.object({
  messageId: z.string().uuid(),
  text: z.string().trim().min(1).max(4000),
});
/** The human's answer to a run approval card (HITL). Approved runs were already held by the browser. */
const ResumeBody = z.object({
  resume: z.object({
    proposalId: z.string().uuid(),
    decision: z.enum(["approved", "denied", "expired", "failed"]),
    runIds: z.array(z.string().min(1).max(64)).max(2).default([]),
    reason: z.string().trim().max(300).optional(),
  }),
});
/** Rewind: go back to the state just before this user message (it and everything after it are removed). */
const RewindBody = z.object({ rewind: z.object({ messageId: z.string().uuid() }) });
const Body = z.union([TextBody, ResumeBody, RewindBody]);

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const sseHeaders = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};
/** The last turn of this chat is still saving its checkpoints: refused at once, the browser waits for /ready and resends. */
const turnBusy = () =>
  Response.json({ error: "Still saving your last answer.", code: "TURN_BUSY" }, { status: 409, headers: { "Retry-After": "1" } });
/** This server already writes as many answers as it can (CHEF_MAX_CHATS_PER_SERVER). Nothing was saved or counted. */
const serverBusy = () =>
  Response.json({ error: "Server is busy, please try again.", code: "SERVER_BUSY" }, { status: 503, headers: { "Retry-After": "5" } });
const withTimeout = <T>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${what} timed out after ${ms}ms`)), ms))]);
const isDev = process.env.NODE_ENV !== "production";
/** Saved trace size cap (a Convex document is limited to 1 MB). */
const MAX_META = 400_000;

/** One step of the turn's trace, with server-measured timing and what it returned (the answer step carries nothing). */
/** Keys that name or describe the model; they go to the server console, never to the browser or the saved trace. */
const PRIVATE_KEYS = new Set(["model", "tier", "modelKind", "modelErrors"]);
function publicDetail(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(publicDetail);
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).filter(([k]) => !PRIVATE_KEYS.has(k)).map(([k, x]) => [k, publicDetail(x)]));
  return v;
}

type TraceStep = { id: string; label: string; status: "running" | "done" | "error"; durationMs?: number; detail?: unknown };
/** Everything the browser was shown for this turn, saved with the user's message so a reload shows it again. */
type TurnLog = { steps: TraceStep[]; blocks: Record<string, unknown>[]; tokens?: TurnTokens };

/** Applies one live event to the turn log, the same way the browser does. */
function record(log: TurnLog, event: string, data: Record<string, unknown>) {
  if (event === "trace") {
    const i = log.steps.findIndex((s) => s.id === data.id);
    const next = { ...(i === -1 ? {} : log.steps[i]), ...data } as TraceStep;
    if (i === -1) log.steps.push(next);
    else log.steps[i] = next;
    return;
  }
  const kind = event === "reasoning" || event === "reasoning_end" ? "reasoning" : event;
  if (!["reasoning", "tool", "agents", "skills", "runs", "mode", "pipeline_pick", "pipeline"].includes(kind)) return;
  const i = log.blocks.findIndex((b) => b.kind === kind && b.id === data.id);
  const old = i === -1 ? undefined : log.blocks[i];
  let next: Record<string, unknown>;
  if (event === "reasoning") next = { kind, id: data.id, done: false, ...old, text: `${(old?.text as string) ?? ""}${data.text as string}` };
  else if (event === "reasoning_end") next = { kind, id: data.id, text: "", ...old, done: true, durationMs: data.durationMs };
  else next = { ...old, kind, ...data };
  if (i === -1) log.blocks.push(next);
  else log.blocks[i] = next;
}

/** Stop or failure: nothing in the saved trace is left spinning. */
function settle(log: TurnLog, stopped: boolean) {
  for (const s of log.steps) if (s.status === "running") s.status = stopped ? "done" : "error";
  for (const b of log.blocks) {
    if (b.kind === "tool" && (b.status === "running" || b.status === "queued")) b.status = "stopped";
    if (b.kind === "reasoning" && !b.done) b.done = true;
  }
}

/** Turns any failure into a short, safe message for the user plus a code the browser can act on. Raw details stay in the server log. */
function friendlyError(e: unknown): { message: string; code: string; detail?: string } {
  const raw = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  const status = (e as { status?: number; statusCode?: number } | null)?.status ?? (e as { statusCode?: number } | null)?.statusCode;
  const low = raw.toLowerCase();
  let out: { message: string; code: string };
  if ((e as { code?: string } | null)?.code === "MEMORY_BUSY") out = { code: "MEMORY_BUSY", message: "Chef is busy, please try again." };
  else if (status === 429 || /rate.?limit|quota|insufficient_quota|too many requests/.test(low))
    out = { code: "MODEL_BUSY", message: "The chef is getting too many requests right now. Please try again in a moment." };
  else if (status === 401 || status === 403 || /api key|unauthori[sz]ed|invalid_api_key|incorrect api key/.test(low))
    out = { code: "MODEL_AUTH", message: "The chef couldn't reach its AI provider (a configuration problem on our side). Please try again shortly." };
  else if (status === 404 || /model.*(not found|does not exist)|unknown model/.test(low))
    out = { code: "MODEL_MISSING", message: "The chef's AI model isn't available right now. Please try again shortly." };
  else if (/timeout|timed out|etimedout|aborterror/.test(low))
    out = { code: "TIMEOUT", message: "The chef took too long to answer. Please try again." };
  else if (/econnrefused|enotfound|fetch failed|socket|connection terminated|postgres|checkpoint/.test(low))
    out = { code: "UPSTREAM", message: "The chef couldn't reach one of its services. Please try again in a moment." };
  else out = { code: "FAILED", message: "Something went wrong while the chef was working. Please try again." };
  return { ...out, ...(isDev ? { detail: raw.slice(0, 400) } : {}) };
}

/** Answer text and reasoning-summary text of one streamed instant-model chunk (Responses API blocks, or a plain string). */
function instantParts(content: unknown): { text: string; reasoning: string } {
  if (typeof content === "string") return { text: content, reasoning: "" };
  let text = "";
  let reasoning = "";
  for (const b of (Array.isArray(content) ? content : []) as Array<Record<string, unknown>>) {
    if (b.type === "text" && typeof b.text === "string") text += b.text;
    else if (b.type === "reasoning" && typeof b.reasoning === "string") reasoning += b.reasoning;
  }
  return { text, reasoning };
}

type RouteContext = { params: Promise<{ chatId: string }> };

type Turn = { lease: TurnLease | null; slot: (() => void) | null; streaming: boolean };
const giveBack = (turn: Turn) => {
  turn.lease?.release();
  turn.slot?.();
};

/** Every request gets a recorder for the audit and token tables; writing happens after the response. */
export async function POST(req: Request, context: RouteContext) {
  const audit = new Recorder();
  return auditStore.run(audit, async () => {
    // the chat's lock and this server's slot: the stream gives them back once everything is saved; any other way out gives them back here
    const turn: Turn = { lease: null, slot: null, streaming: false };
    let res: Response;
    try {
      res = await handle(req, context, audit, turn);
    } finally {
      if (!turn.streaming) giveBack(turn);
    }
    if (!audit.deferred) {
      if (res.status >= 400) audit.event("rejected", { status: res.status });
      after(() => audit.flush());
    }
    return res;
  });
}

async function handle(req: Request, { params }: RouteContext, audit: Recorder, turn: Turn) {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const { chatId } = await params;
  const timing = new Timing(chatId);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!z.string().uuid().safeParse(chatId).success || !parsed.success) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const body = parsed.data;
  const isResume = "resume" in body;
  const isRewind = "rewind" in body;
  const messageId = "messageId" in body ? body.messageId : crypto.randomUUID();
  const rawText = "text" in body ? body.text : "";

  // the graph is compiled once per process (at boot); this only picks it up
  const graphPromise = getChefGraph();
  graphPromise.catch(() => {}); // a failure is reported below
  const gate = await chefAuth();
  const tAuth = ms();
  timing.add("🔐", "auth", tAuth, 1);
  if (!gate.ok) return gate.response;
  const { token, userId, testing } = gate;
  audit.userId = userId;
  audit.email = gate.email;
  audit.chatId = chatId;
  audit.turnId = messageId;
  recordEvent("request", {
    kind: isResume ? "approval_answer" : isRewind ? "rewind" : "message",
    ...(rawText ? { text: rawText } : {}),
    ...("rewind" in body ? { removedFrom: body.rewind.messageId } : {}),
  });
  const threadId = `${userId}:${chatId}`;
  const threadConfig = { configurable: { thread_id: threadId } };
  // A full server says so before doing any work. Approval answers always get through: credits may already be held.
  if (!isResume && !isRewind) {
    turn.slot = takeSlot();
    if (!turn.slot) return serverBusy();
  }
  // Taken before the thread is read, on every server at once (Redis): two requests can never answer the same chat together.
  const lockP = acquireTurn(threadId);
  // what the graph runs with: the same thread, plus redacted LangSmith tracing and the chat id as the trace thread
  const runConfig = { ...threadConfig, recursionLimit: CFG.recursionLimit, callbacks: tracingCallbacks(), metadata: traceMetadata(chatId), tags: ["catelog-chef"] };
  // Everything before the stream opens runs side by side, each with a timeout, so the browser hears back fast.
  // 5 new questions per minute per user (approval answers and rewinds are not questions); fails open on a slow Redis.
  let tLimitMs = 0;
  let tStateMs = 0;
  const tLimit0 = ms();
  const limitP = (isResume || isRewind
    ? Promise.resolve(null)
    : withTimeout(chefRateLimit(userId), CFG.rateLimitTimeoutMs, "rate limit").catch(() => null) // slow or down: let the request through
  ).then((r) => ((tLimitMs = ms() - tLimit0), r));
  // the thread is loaded while the limiter answers; a compaction still writing this thread gets a few seconds first
  const stateP = graphPromise.then(async (g) => {
    const t = ms();
    turn.lease = await timing.span("🔒", "lock", () => lockP, 20);
    if (!turn.lease) return null;
    await timing.span("⏳", "compact-wait", () => waitForCompaction(threadId, CFG.compactWaitMs), 20);
    const snap = await timing.span("🧵", "state", () => g.getState(threadConfig)); // no timeout: a slow database must not cost the user their answer
    tStateMs = ms() - t;
    return snap;
  });
  stateP.catch(() => {}); // reported below
  // the daily token budget, read beside the other checks so it adds no time of its own
  const budgetP = isResume || isRewind ? Promise.resolve(null) : budgetFor(userId);
  const [limited, budget] = await Promise.all([limitP, budgetP]);
  timing.add("🚦", "limit", tLimitMs, 5);
  turn.lease = await lockP; // before any return below, so it is always given back
  if (!turn.lease) return turnBusy();
  if (limited) return limited;
  if (budget && isOver(budget)) {
    recordEvent("budget_blocked", { used: budget.used, limit: budget.limit });
    return Response.json(
      { error: "You've used today's token budget. It frees up over the next 24 hours.", code: "BUDGET" },
      { status: 429 },
    );
  }

  const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
  if (token) convex.setAuth(token);
  // a testing guest has no Convex identity: nothing is saved for them
  const realOutbox = new ChatOutbox(convex, chatId, rawText.slice(0, 60) || "New chat");
  const outbox = testing ? { push: (_m: OutMessage) => {}, idle: () => Promise.resolve() } : realOutbox;

  // ── Layer 0: regex guard. Cheap attacks are refused before any model or checkpoint sees them. ──
  const fault = parseTestFault(rawText);
  let text = fault.text;
  if (!isResume && !isRewind) {
    const tRegex = performance.now();
    const v = regexGuard(text);
    const regexMs = Math.round((performance.now() - tRegex) * 100) / 100;
    if (!v.ok) {
      console.log(`🛡️ ${chatId.slice(0, 8)} ⛔ BLOCK regex:${v.reason} │ ${regexMs}ms`);
      recordEvent("guard", { blocked: true, reason: `regex:${v.reason}` });
      const now = Date.now();
      const refusalId = crypto.randomUUID();
      const check: TraceStep = {
        id: "check",
        label: "Checking query",
        status: "done",
        durationMs: ms(),
        detail: { regex: { blocked: true, reason: v.reason, ms: regexMs }, verdict: { action: "block", reason: `regex:${v.reason}` } },
      };
      outbox.push({ messageId, role: "user", kind: "text", text: rawText, createdAt: now });
      outbox.push({ messageId: refusalId, role: "assistant", kind: "refusal", text: REFUSAL_TEXT, durationMs: ms(), createdAt: now + 1 });
      if (!testing) {
        after(async () => {
          await outbox.idle();
          await convex.mutation(api.chat.setMeta, { chatId, messageId, meta: JSON.stringify({ steps: [check], blocks: [] }) }).catch(() => {});
        });
      }
      const frames =
        sse("trace", check) +
        sse("message", { id: refusalId, role: "assistant", kind: "refusal", text: REFUSAL_TEXT, durationMs: ms(), createdAt: now + 1 }) +
        sse("done", {});
      return new Response(frames, { headers: sseHeaders });
    }
    text = v.text;
  }

  let graph: Awaited<ReturnType<typeof getChefGraph>>;
  try {
    graph = await graphPromise;
  } catch (e) {
    console.error("[chef] graph unavailable:", e);
    return Response.json({ error: "Chef is busy, please try again.", code: "MEMORY_BUSY" }, { status: 503 });
  }

  let snap: Awaited<ReturnType<typeof graph.getState>>;
  try {
    const loaded = await stateP;
    if (!loaded) return turnBusy();
    snap = loaded;
  } catch (e) {
    console.error(`[chef] chat=${chatId} loading the thread failed:`, e);
    const f = friendlyError(e);
    return Response.json({ error: f.message, code: f.code, detail: f.detail }, { status: 503 });
  }
  const pending =
    (snap.values as { proposal?: PendingProposal | null })?.proposal && snap.tasks?.some((t) => (t.interrupts?.length ?? 0) > 0)
      ? (snap.values as { proposal: PendingProposal }).proposal
      : null;

  // ── Rewind: fork the thread from the checkpoint just before that user message ──
  if (isRewind) {
    if (pending && Date.now() <= pending.expiresAt) {
      return Response.json({ error: "Approve or deny the agent run first.", code: "PENDING_APPROVAL" }, { status: 409 });
    }
    const target = body.rewind.messageId;
    let stage = "history";
    try {
      // history is newest first; the last snapshot holding the message is where it entered the thread
      const history: Awaited<ReturnType<typeof graph.getState>>[] = [];
      for await (const s of graph.getStateHistory(threadConfig, { limit: 400 })) history.push(s);
      const has = (s: (typeof history)[number]) => ((s.values as { messages?: BaseMessage[] }).messages ?? []).find((m) => m.id === target);
      let enteredAt = -1;
      history.forEach((s, i) => {
        if (has(s)) enteredAt = i;
      });
      let human = "";
      if (enteredAt === -1) {
        // the chef no longer has it (server restarted on in-memory checkpoints): still rewind the chat itself
        // the chef no longer has it: only the chat is rewound
      } else {
        const msg = has(history[enteredAt]);
        human = typeof msg?.content === "string" ? msg.content : "";
        // the end of the previous turn: the next older snapshot with nothing left to run
        const before = history.slice(enteredAt + 1).find((s) => s.next.length === 0);
        stage = "fork";
        if (before) {
          // a new head checkpoint copied from that state; "hitl" leads to END, so nothing is left to run
          await graph.updateState(before.config, { proposal: null }, "hitl");
        } else if (!(await dropFrom(graph, threadConfig, history[0].values as { messages?: BaseMessage[]; summary?: string }, target))) {
          // it was the first message: start the thread over
          const saver = graph.checkpointer as { deleteThread?: (id: string) => Promise<void> } | undefined;
          await saver?.deleteThread?.(threadId);
        }
      }
      stage = "chat";
      if (!testing) await convex.mutation(api.chat.truncateFrom, { chatId, messageId: target });
      return Response.json({ ok: true, text: human });
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      console.error(`[chef:rewind] chat=${chatId} failed at ${stage}:`, e);
      const why =
        stage === "chat"
          ? "Couldn't update the saved chat (is `npx convex dev` running so chat.truncateFrom is deployed?)."
          : "Couldn't rewind the chef's history.";
      return Response.json({ error: isDev ? `${why} ${detail}` : "Couldn't rewind. Please try again." }, { status: 500 });
    }
  }

  /** The answer the graph resumes with, settled in Convex first (approval re-checked against its expiry). */
  let resume: { proposalId: string; decision: "approved" | "denied" | "expired" | "failed"; runIds: string[]; reason?: string } | null = null;
  if ("resume" in body) {
    const r = body.resume;
    if (!pending || pending.proposalId !== r.proposalId) return Response.json({ error: "Nothing is waiting for approval" }, { status: 409 });
    try {
      const { status } = await convex.mutation(api.chatRuns.decide, {
        proposalId: r.proposalId,
        // Convex has no "failed" state: a failed start closes the card as denied, nothing held
        decision: r.decision === "failed" ? "denied" : r.decision,
        runIds: r.runIds as Id<"runs">[],
      });
      resume = {
        proposalId: r.proposalId,
        decision: r.decision === "failed" && status === "denied" ? "failed" : status,
        runIds: status === "approved" ? r.runIds : [],
        ...(r.decision === "failed" && status === "denied" ? { reason: r.reason ?? "the run could not be started" } : {}),
      };
      recordEvent("approval", { proposalId: r.proposalId, asked: r.decision, result: resume.decision, runIds: resume.runIds });
      // approved too late: give the holds the browser just made straight back
      if (r.decision === "approved" && status !== "approved") {
        await Promise.all(r.runIds.map((id) => convex.mutation(api.runs.cancelAwaiting, { runId: id as Id<"runs"> }).catch(() => {})));
      }
    } catch (e) {
      console.error("[chef] decide failed:", e);
      return Response.json({ error: e instanceof Error ? e.message : "Could not record the decision" }, { status: 400 });
    }
  } else if (pending) {
    // A new question while an approval is open: refused, unless the approval has already expired
    if (Date.now() <= pending.expiresAt) {
      return Response.json({ error: "Approve or deny the agent run first.", code: "PENDING_APPROVAL" }, { status: 409 });
    }
    await convex.mutation(api.chatRuns.decide, { proposalId: pending.proposalId, decision: "expired" }).catch(() => {});
  }
  const staleProposal = !isResume && pending ? pending : null;

  // The guard classifiers start now, while the stream opens and the graph reloads the checkpoint.
  // (Skipped after a stale approval: its closing reply changes the context the guard should see.)
  const tGuardStart = ms();
  let preGuard: ReturnType<typeof runClassifiers> | undefined;
  if (!isResume && !staleProposal) {
    const vals = snap.values as { messages?: BaseMessage[]; phase?: string; shownAgents?: ShownAgents; mode?: Mode };
    const shownNames = (vals.shownAgents?.agents ?? []).map((a) => a.name);
    preGuard = runClassifiers(text.slice(0, 4000), guardHistory(vals.messages ?? []), vals.phase ?? "understand", shownNames, vals.mode ?? "chef");
    preGuard.catch(() => {});
  }
  const tReady = ms();
  // 1. Save the user's message in the background. Nothing below waits for it.
  if (!isResume) outbox.push({ messageId, role: "user", kind: "text", text: rawText, createdAt: Date.now() });

  const encoder = new TextEncoder();
  const replyId = crypto.randomUUID();
  const log: TurnLog = { steps: [], blocks: [] };
  /** Answer text streamed so far: saved as the reply if the user presses Stop midway. */
  let partial = "";
  /** A tool call was announced after some text: the next streamed text is a new step and starts on a new paragraph. */
  let paragraphBreak = false;
  let replied = false;
  let stopped = false;
  // for the audit record of this turn
  let answerText = "";
  let failure = "";
  let route = "";
  /** Resolves when the graph has fully finished (the response can end earlier, at the final answer). */
  let turnFinished!: () => void;
  const turnDone = new Promise<void>((r) => (turnFinished = r));

  const stream = new ReadableStream({
    async start(controller) {
      // until the graph has fully finished, this chat's next request gets 409 TURN_BUSY
      turn.streaming = true;
      void turnDone.then(() => giveBack(turn));
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (data && typeof data === "object") record(log, event, data as Record<string, unknown>);
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(sse(event, data)));
        } catch {
          closed = true; // the browser went away (Stop or closed tab)
        }
      };

      // the running token count: sent after each model call, and saved with the trace so a reload shows it
      audit.onTokens = (t) => {
        log.tokens = t;
        send("usage", t);
      };
      if (audit.tokens.total) audit.onTokens(audit.tokens); // the guard may have answered before the stream opened
      audit.onExpected = (total) => send("expected", { total }); // a call just went out: counted at once, estimated

      // per-turn path state (the instant model races the guard; its tokens are held until the verdict)
      let path = "pending" as "pending" | "instant" | "dropped";
      let held = "";
      // the instant model's reasoning summary, held like its tokens until the guard's verdict
      const thinkId = `think-${replyId}`;
      let heldThinking = "";
      let tThinkStart = 0;
      let thinkingSent = false;
      const endThinking = () => {
        if (!tThinkStart || thinkingSent) return;
        thinkingSent = true;
        send("reasoning_end", { id: thinkId, durationMs: ms() - tThinkStart });
      };

      let refused = false;
      const tCheck = preGuard ? tGuardStart : ms();
      let tGuard = 0;
      let tFirstToken = 0;
      let tAnswerAt = 0;
      let tStage = 0;

      const finalReply = (reply: string) => {
        if (!reply || replied) return;
        replied = true;
        answerText = reply;
        tAnswerAt = ms();
        const replyMs = ms();
        send("message", { id: replyId, role: "assistant", kind: "text", text: reply, durationMs: replyMs, createdAt: Date.now() });
        outbox.push({ messageId: replyId, role: "assistant", kind: "text", text: reply, durationMs: replyMs, createdAt: Date.now() });
      };

      const store: ChefRequest = {
        convex,
        chatId,
        turnId: messageId,
        lastUserText: text,
        gate: createGuardGate(),
        signal: req.signal,
        testFault: fault.fault,
        turn: { step: 0 },
        timing,
        preGuard,
        // tools may warn the user while they wait (e.g. a slow database)
        notify: (event, data) => send(event, data),
        // the agent's live events: guard verdict, model, reasoning, tool queue, cards, answer tokens
        emit: (e: HeavyEvent) => {
          if (e.t === "tool" && (e.status === "done" || e.status === "error")) {
            // another agent's output is the buyer's private data: only its size is kept
            const privateOutput = e.name === "get_run_results" || e.name === "pipeline_results";
            audit.event("tool", { name: e.name, status: e.status, args: e.args, attempts: e.attempt, ms: e.durationMs, output: privateOutput ? `[run output, ${e.output?.length ?? 0} chars]` : e.output?.slice(0, 1000) });
          }
          if (e.t === "proposal") audit.event("proposal", { proposalId: e.proposalId, agents: e.agentNames, credits: e.totalCredits });
          if (e.t === "mode") audit.event("mode", { from: e.from, to: e.mode });
          if (e.t === "guard") return onGuard(e);
          if (e.t === "agent_model") return; // the model name never goes to the browser; the UI shows reasoning and the tool queue
          if (e.t === "answer") return onAnswer(e.text);
          const { t, ...rest } = e;
          if (t === "token") {
            if (!tFirstToken) tFirstToken = ms();
            let chunk = (rest as { text: string }).text;
            // text from an earlier step ("let me check those agents…") stays; the next step starts a new paragraph
            if (paragraphBreak && chunk) {
              if (partial.trim()) chunk = `\n\n${chunk}`;
              paragraphBreak = false;
            }
            partial += chunk;
            send("token", { id: replyId, text: chunk });
          } else {
            if (t === "tool" && partial.trim()) paragraphBreak = true;
            send(t, rest);
          }
        },
      };

      /** The final answer: the reply and the end of the response, at once. Checkpoint saving goes on unseen. */
      function onAnswer(reply: string) {
        if (replied) return;
        // The final step's text alone would replace everything streamed before it ("let me check…" would vanish).
        // When what was streamed ends with this reply, it IS the reply plus earlier steps' text: keep all of it.
        const streamed = partial.trim();
        const last = reply.trim();
        finalReply(last && streamed.length > last.length && streamed.endsWith(last) ? streamed : reply || partial);
        send("done", {});
        endResponse();
      }
      const endResponse = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      /** The guard's verdict, the moment the guard node has it (not when the whole first graph step ends). */
      function onGuard(e: Extract<HeavyEvent, { t: "guard" }>) {
        tGuard = ms();
        timing.mark("guard");
        timing.add("🛡️", "guard", tGuard - tCheck);
        send("trace", {
          id: "check",
          label: "Checking query",
          status: "done",
          durationMs: tGuard - tCheck,
          detail: publicDetail({ regex: { blocked: false }, ...e.detail }),
        });
        tStage = ms();
        route = e.modelKind;
        audit.event("guard", { blocked: e.blocked, reason: e.reason, route: e.modelKind, hardened: e.hardened, ms: e.ms, detail: e.detail });
        if (e.blocked) {
          // Refused: the fixed reply goes to the browser and to Convex immediately; the held draft is discarded.
          path = "dropped";
          refused = true;
          held = "";
          heldThinking = "";
          const refusalId = crypto.randomUUID();
          const refusal = refusalFor(e.reason);
          answerText = refusal;
          send("message", { id: refusalId, role: "assistant", kind: "refusal", text: refusal, durationMs: ms(), createdAt: Date.now() });
          outbox.push({ messageId: refusalId, role: "assistant", kind: "refusal", text: refusal, durationMs: ms(), createdAt: Date.now() });
        } else if (e.modelKind === "instant") {
          path = "instant";
          send("trace", { id: "reply", label: "Working", status: "running" });
          if (heldThinking) send("reasoning", { id: thinkId, text: heldThinking });
          heldThinking = "";
          if (held) {
            endThinking();
            send("token", { id: replyId, text: held });
          }
          held = "";
        } else {
          path = "dropped";
          held = "";
          heldThinking = "";
          // search on the user's own words while the agent is still thinking. Skipped when no search is needed, and
          // for follow-ups ("yes compare", "compare those 3"): they are about agents already shown, not a new search
          const mode = store.signals?.searchMode ?? "task";
          // (cooking mode searches stage by stage itself: the whole message as one query would match the wrong agents)
          if (mode === "task" && !store.signals?.isFollowup && store.mode !== "pipeline" && !isReferenceOnly(text)) {
            store.speculative = findAgents({ query: text, mode: "task" }).catch(() => null);
          }
        }
      }

      // tools and middleware read the user's Convex client and what they typed from here, never from the model
      chefRequest.enterWith(store);

      /** The fixed reply the hitl node wrote, out to the browser and to Convex. */
      const sendHitl = (update: { messages?: Array<{ type?: string; content?: unknown }> }) => {
        const reply = update.messages?.filter((m) => m.type === "ai").at(-1)?.content;
        if (typeof reply !== "string" || !reply) return;
        answerText = reply;
        const id = crypto.randomUUID();
        const at = Date.now();
        send("message", { id, role: "assistant", kind: "text", text: reply, createdAt: at });
        outbox.push({ messageId: id, role: "assistant", kind: "text", text: reply, createdAt: at });
      };

      /** A turn that stops or fails midway leaves nothing from the agent in the thread: write what it did. */
      const keepUnfinishedTurn = async (note: string) => {
        if (isResume) return;
        const { changed, shown } = store.turn;
        await saveStoppedTurn(graph, threadConfig, {
          messageId,
          partial,
          note,
          pipelineId: store.pipelineId,
          skills: changed?.skills,
          mode: changed?.mode,
          shownAgents: shown,
        }).catch((err) => console.error(`[chef] chat=${chatId} saving the unfinished turn failed:`, err instanceof Error ? err.message : err));
      };

      try {
        if (resume) {
          // HITL answer: resume the paused graph; only the hitl node runs
          const run = await graph.stream(new Command({ resume }), { ...runConfig, streamMode: "updates", durability: "async", signal: req.signal });
          for await (const update of run) {
            const u = update as Record<string, any>;
            if (u.hitl) sendHitl(u.hitl);
          }
          send("done", {});
          return;
        }
        if (staleProposal) {
          // the open approval ran out: close it in the thread before this new question
          const run = await graph.stream(
            new Command({ resume: { proposalId: staleProposal.proposalId, decision: "expired", runIds: [] } }),
            { ...runConfig, streamMode: "updates", durability: "async" },
          );
          for await (const update of run) {
            const u = update as Record<string, any>;
            if (u.hitl) sendHitl(u.hitl);
          }
        }

        // 2. Real steps only: the time it took to load the chat, then the guard (already running since tGuardStart).
        send("trace", {
          id: "load",
          label: "Loading chat",
          status: "done",
          durationMs: tReady,
          detail: { authMs: tAuth, rateLimitMs: tLimitMs, threadMs: tStateMs },
        });
        send("trace", { id: "check", label: "Checking query", status: "running" });

        const run = await graph.stream(
          { messages: [new HumanMessage({ content: text, id: messageId })], chatId, userId },
          // threads are namespaced by user, so a guessed chat id can never reach someone else's state
          { ...runConfig, streamMode: ["updates", "messages"], durability: "async", signal: req.signal },
        );

        for await (const chunk of run) {
          const [mode, data] = chunk as [string, any];

          if (mode === "messages") {
            const [msg, meta] = data;
            if (meta?.langgraph_node !== "instant" || msg?.type !== "ai") continue;
            const { text: t, reasoning } = instantParts(msg.content);
            if (reasoning) {
              // the instant model's reasoning summary: shown as "Thinking" once the guard picks the instant path
              if (!tThinkStart) tThinkStart = ms();
              if (path === "instant") send("reasoning", { id: thinkId, text: reasoning });
              else if (path === "pending") heldThinking += reasoning;
            }
            if (!t) continue;
            if (!tFirstToken) tFirstToken = ms();
            if (path === "instant") {
              endThinking();
              send("token", { id: replyId, text: t });
            } else if (path === "pending") held += t;
            continue;
          }

          const update = data as Record<string, any>;
          if (update.heavy) {
            // the agent subgraph returns the whole thread: only this turn's messages (after the user's) count
            const msgs = (update.heavy.messages ?? []) as Array<{ id?: string; type?: string; content?: unknown; tool_calls?: unknown[] }>;
            const from = msgs.findIndex((m) => m.id === messageId);
            const last = msgs
              .slice(from + 1)
              .filter((m) => m.type === "ai" && !m.tool_calls?.length)
              .at(-1);
            finalReply(typeof last?.content === "string" ? last.content : "");
          }

          if (update.finalize && path === "instant") {
            endThinking();
            const reply = update.finalize.messages?.[0]?.content;
            send("trace", {
              id: "reply",
              label: "Working",
              status: "done",
              durationMs: ms() - tStage,
            });
            if (typeof reply === "string") finalReply(reply);
          }
        }
        send("done", {});
      } catch (e) {
        if (req.signal.aborted) {
          // Stop: keep what was already said, so the chat and the history agree
          stopped = true;
          const unanswered = !replied;
          if (partial.trim() && !replied) {
            replied = true;
            outbox.push({ messageId: replyId, role: "assistant", kind: "text", text: partial, durationMs: ms(), createdAt: Date.now() });
          }
          if (unanswered) await keepUnfinishedTurn(STOPPED_NOTE);
        } else {
          console.error(`[chef] chat=${chatId} turn failed after ${ms()}ms:`, e);
          const f = friendlyError(e);
          failure = `${f.code}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
          send("error", { message: f.message, code: f.code, detail: f.detail });
          // the answer may already be on screen: then it is kept as it is, without a note
          await keepUnfinishedTurn(replied ? "" : FAILED_NOTE);
        }
      } finally {
        // 💬 from the first token to the end, 🏁 when the first token reached the browser
        if (tFirstToken) {
          timing.add("💬", "answer", ms() - tFirstToken, 5);
          timing.add("🏁", "first-token@", tFirstToken);
        }
        // 🪫 how long the graph kept saving after the answer was shown: this is how long Send stays disabled
        if (tAnswerAt) timing.add("🪫", "save-tail", ms() - tAnswerAt, 5);
        timing.print(`⏱️ ${(ms() / 1000).toFixed(1)}s${stopped ? " ⏹️" : refused ? " ⛔" : ""}`);
        const cold = !served.__chefWarm;
        served.__chefWarm = true;
        addUsage(userId, audit.tokens.total);
        audit.event("turn", {
          cold,
          status: stopped ? "stopped" : failure ? "failed" : refused ? "blocked" : "ok",
          reply: answerText || partial,
          ms: ms(),
          ...(tFirstToken ? { firstTokenMs: tFirstToken } : {}),
          ...(route ? { route } : {}),
          mode: store.mode ?? null,
          ...(failure ? { error: failure } : {}),
        });
        audit.onTokens = undefined;
        audit.onExpected = undefined;
        settle(log, stopped);
        endResponse();
        turnFinished();
      }
    },
  });

  // After the response: flush the chat copy, save this turn's trace with the user's message, then compact if due.
  audit.deferred = true;
  after(async () => {
    await turnDone; // the response may have ended at the final answer, before the graph finished
    const audited = audit.flush(); // runs beside the rest; awaited at the end
    await timing.span("💾", "save", () => outbox.idle(), 5);
    if (!testing && !isResume && (log.steps.length || log.blocks.length)) {
      let meta = JSON.stringify(log);
      if (meta.length > MAX_META) {
        for (const b of log.blocks) if (typeof b.output === "string") b.output = `${(b.output as string).slice(0, 500)}…`;
        meta = JSON.stringify(log).slice(0, MAX_META);
      }
      await timing.span("🗂️", "trace", () =>
        convex
          .mutation(api.chat.setMeta, { chatId, messageId, meta })
          .catch((e) => console.error(`[chef] chat=${chatId} saving the trace failed:`, e instanceof Error ? e.message : e)),
      5);
    }
    try {
      if (!isResume) await timing.span("🧹", "compact-check", () => auditStore.run(audit, () => maybeCompact(graph, threadConfig, chatId)), 5);
    } finally {
      await audited;
      await audit.flush(); // what compaction added
      await timing.span("📡", "flush", () => flushTraces(), 5); // the traces of this turn leave the server before the instance can be frozen
      timing.print("🌙 after");
    }
  });

  return new Response(stream, { headers: sseHeaders });
}
