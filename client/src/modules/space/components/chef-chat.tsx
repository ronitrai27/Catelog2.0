"use client";

import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { Check, Copy, RotateCcw, ThumbsDown, ThumbsUp, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { ChefBlocks, ThinkingMatrix, type Block } from "./chef-blocks";
import { PixelStatus, type ChefPhase } from "./chef-pixel-status";
import { TraceScope, useTraceOpen } from "./trace-state";
import { ChefMarkdown } from "./chef-markdown";
import { fmtTokens, newMeter, type TokenMeter, type TurnTokens } from "./chef-token-meter";
import { Tip } from "./tip";
import { RunDoneActions, RunProposalCard, type HitlAnswer, type ProposalView } from "./chef-run-card";
import { api } from "../../../../convex/_generated/api";

export type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  kind: "text" | "refusal" | "proposal" | "run_done";
  text: string;
  createdAt: number;
  /** kind "proposal": the run approval card (HITL). */
  proposal?: ProposalView;
  /** kind "run_done": the run that finished. */
  runId?: string;
  /** Milliseconds the chef took, saved with the reply. */
  durationMs?: number;
  /** User messages: the saved trace of that turn (steps and blocks, JSON), so a reload shows it again. */
  meta?: string;
};
/** A trace step: server-measured duration and what it returned (shown in a code block). */
export type Step = {
  id: string;
  label: string;
  status: "running" | "done" | "error";
  durationMs?: number;
  detail?: unknown;
  /** Browser clock when the step started (live timer only). */
  startedAt?: number;
};

const fmtTime = (t: number) =>
  new Date(t).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Chat state for one conversation. The list comes from Convex (so a refresh keeps everything); the message just
 * sent and the live trace are held locally until Convex has them, and merge by message id.
 */
export function useChefChat(chatId: string | null) {
  const saved = useQuery(api.chat.messages, chatId ? { chatId } : "skip");
  const [local, setLocal] = useState<ChatMsg[]>([]);
  const [traces, setTraces] = useState<Record<string, Step[]>>({});
  const [blocks, setBlocks] = useState<Record<string, Block[]>>({});
  /** Tokens used per turn, by user message id (server totals). */
  const [tokens, setTokens] = useState<Record<string, TurnTokens>>({});
  /** The running turn's counter, read by the live meter without re-rendering the chat. */
  const meter = useRef<TokenMeter>(newMeter());
  const [busy, setBusy] = useState(false);
  /**
   * The last answer is shown but the chef is still saving this chat's thread: Send stays disabled (typing is fine) until
   * the server says it is done, so the next message can never read a half-saved thread. The server holds the request
   * open instead of the browser polling, so there is no timer here.
   */
  const [saving, setSaving] = useState(false);
  const savingSeq = useRef(0);
  const waitReady = useCallback(async (cid: string, signal?: AbortSignal) => {
    for (;;) {
      const r = (await fetch(`/api/chef/${cid}/ready`, { signal })
        .then((x) => (x.ok ? x.json() : null))
        .catch(() => null)) as { ready?: boolean } | null;
      if (!r || r.ready || signal?.aborted) return; // unreachable or signed out: never block the user
    }
  }, []);
  const holdUntilSaved = useCallback(
    (cid: string) => {
      const seq = ++savingSeq.current;
      setSaving(true);
      void waitReady(cid).finally(() => {
        if (savingSeq.current === seq) setSaving(false);
      });
    },
    [waitReady],
  );
  useEffect(() => {
    savingSeq.current++;
    setSaving(false);
  }, [chatId]);
  /** Turns that failed, by user message id: shown in the chat as an error bubble with a Retry button. */
  const [errors, setErrors] = useState<Record<string, { message: string; detail?: string }>>({});
  /** Ids removed by a rewind: hidden right away, before Convex catches up. */
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  /** The request in flight, so Stop can abort it. */
  const inflight = useRef<AbortController | null>(null);
  /**
   * Background compaction, UI only: a small chip while the older messages are being summarised after a turn.
   * Never part of the messages, never saved, never sent to the agent.
   */
  const [compaction, setCompaction] = useState<"idle" | "running" | "done">("idle");
  /** The summary the agent reads after the last compaction (shown when the note is opened). */
  const [compactionSummary, setCompactionSummary] = useState("");
  const compactionWatch = useRef<AbortController | null>(null);
  const watchCompaction = useCallback(async (cid: string) => {
    compactionWatch.current?.abort();
    const ac = new AbortController();
    compactionWatch.current = ac;
    try {
      const started = await fetch(`/api/chef/${cid}/compaction?phase=start`, { signal: ac.signal }).then((r) => (r.ok ? r.json() : null));
      if (!started?.running) return;
      setCompaction("running");
      setCompactionSummary("");
      const ended = await fetch(`/api/chef/${cid}/compaction?phase=end`, { signal: ac.signal }).then((r) => (r.ok ? r.json() : null));
      // stays up (it can be opened to read the summary) until the next question
      setCompactionSummary(typeof ended?.summary === "string" ? ended.summary : "");
      setCompaction("done");
    } catch {
      if (!ac.signal.aborted) setCompaction("idle");
    }
  }, []);
  useEffect(() => {
    setCompaction("idle");
    return () => compactionWatch.current?.abort();
  }, [chatId]);

  // Clear: no chat selected means nothing left over from the last one
  useEffect(() => {
    if (chatId === null) {
      setLocal([]);
      setTraces({});
      setBlocks({});
      setTokens({});
      setErrors({});
      setHidden(new Set());
    }
  }, [chatId]);

  /** Traces saved with each user message (after a reload, or for older turns). Live ones take precedence. */
  const savedTrace = useMemo(() => {
    const steps: Record<string, Step[]> = {};
    const bl: Record<string, Block[]> = {};
    const used: Record<string, TurnTokens> = {};
    for (const m of saved ?? []) {
      const meta = (m as ChatMsg).meta;
      if (!meta) continue;
      try {
        const parsed = JSON.parse(meta) as { steps?: Step[]; blocks?: Block[]; tokens?: TurnTokens };
        if (parsed.tokens?.total) used[m.id] = parsed.tokens;
        if (parsed.steps?.length) steps[m.id] = parsed.steps;
        if (parsed.blocks?.length) bl[m.id] = parsed.blocks;
      } catch {
        /* a trace cut at the size cap: skip it */
      }
    }
    return { steps, blocks: bl, tokens: used };
  }, [saved]);
  const allTokens = useMemo(() => ({ ...savedTrace.tokens, ...tokens }), [savedTrace, tokens]);
  const allTraces = useMemo(() => ({ ...savedTrace.steps, ...traces }), [savedTrace, traces]);
  const allBlocks = useMemo(() => ({ ...savedTrace.blocks, ...blocks }), [savedTrace, blocks]);

  const messages = useMemo(() => {
    const byId = new Map<string, ChatMsg>();
    for (const m of local) byId.set(m.id, m);
    for (const m of saved ?? []) byId.set(m.id, m); // the saved copy wins
    return [...byId.values()].filter((m) => !hidden.has(m.id)).sort((a, b) => a.createdAt - b.createdAt);
  }, [local, saved, hidden]);

  // An open approval card blocks new questions until it is answered (or runs out)
  const [now, setNow] = useState(() => Date.now());
  const openProposal = messages.find((m) => m.proposal?.status === "pending" && m.proposal.expiresAt > now)?.proposal ?? null;
  useEffect(() => {
    if (!openProposal) return;
    const t = setTimeout(() => setNow(Date.now()), Math.max(0, openProposal.expiresAt - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [openProposal]);

  /** The human's answer to an approval card: the route records it and resumes the chef. */
  const answer = useCallback(
    async (a: HitlAnswer): Promise<boolean> => {
      if (!chatId) return false;
      try {
        let res: Response;
        for (;;) {
          res = await fetch(`/api/chef/${chatId}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ resume: a }),
          });
          // the turn that put the card up is still saving: wait for the server to say so, then send the answer again
          if (res.status !== 409 || ((await res.clone().json().catch(() => null)) as { code?: string } | null)?.code !== "TURN_BUSY") break;
          await waitReady(chatId);
        }
        if (!res.ok || !res.body) {
          const err = (await res.json().catch(() => null)) as { error?: string } | null;
          toast.error(err?.error ?? "Couldn't send your answer. Please try again.");
          return false;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        let failed = false;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const frames = buf.split(/\r?\n\r?\n/);
          buf = frames.pop() ?? "";
          for (const frame of frames) {
            const event = /^event: (.*)$/m.exec(frame)?.[1];
            const data = /^data: (.*)$/m.exec(frame)?.[1];
            if (event === "message" && data) {
              const msg = JSON.parse(data) as ChatMsg;
              setLocal((l) => [...l.filter((m) => m.id !== msg.id), msg]);
            }
            if (event === "error") failed = true;
          }
        }
        holdUntilSaved(chatId);
        return !failed;
      } catch {
        toast.error("Connection lost. Please try again.");
        return false;
      }
    },
    [chatId, waitReady, holdUntilSaved],
  );

  /** Stop: abort the stream. The server keeps what was already said; unfinished steps are marked stopped here. */
  const stop = useCallback(() => {
    inflight.current?.abort();
  }, []);

  const send = useCallback(async function run(
    targetChatId: string,
    text: string,
    retryId?: string,
  ): Promise<"not_taken" | void> {
    const id = retryId ?? crypto.randomUUID();
    // a retry reuses the id, so the message is neither duplicated here nor in Convex
    setLocal((l) =>
      l.some((m) => m.id === id)
        ? l
        : [
            ...l,
            { id, role: "user", kind: "text", text, createdAt: Date.now() },
          ],
    );
    setErrors(({ [id]: _cleared, ...rest }) => rest);
    meter.current = newMeter();
    setTokens(({ [id]: _old, ...rest }) => rest);
    setTraces((t) => ({
      ...t,
      // the server replaces this with the real time it took, then streams "Checking query" when the guard runs
      [id]: [{ id: "load", label: "Loading chat", status: "running", startedAt: Date.now() }],
    }));
    setBusy(true);
    compactionWatch.current?.abort(); // a new question hides the chip
    setCompaction("idle");
    const ac = new AbortController();
    inflight.current = ac;

    /**
     * Stream updates (tokens, reasoning, tool and step events) arrive far faster than the screen can show them.
     * They are queued and applied together about every 80 ms as one low-priority update, so typing, scrolling and
     * opening a trace stay smooth. Anything that must land in order (errors, stop, the end) calls flushNow() first.
     */
    const queue: (() => void)[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const flushNow = () => {
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = null;
      const fns = queue.splice(0);
      if (fns.length) startTransition(() => fns.forEach((f) => f()));
    };
    const later = (fn: () => void) => {
      queue.push(fn);
      if (!flushTimer) flushTimer = setTimeout(flushNow, 80);
    };

    /** Upsert a step; its start time is the first time it was seen running, so its timer never restarts. */
    const setStep = (step: Step) =>
      later(() => setTraces((t) => {
        const steps = t[id] ?? [];
        const i = steps.findIndex((s) => s.id === step.id);
        const next = { ...(i === -1 ? { startedAt: Date.now() } : steps[i]), ...step };
        return { ...t, [id]: i === -1 ? [...steps, next] : steps.map((s, j) => (j === i ? next : s)) };
      }));
    /** Add a block, or update the one with the same kind and id. `merge` can build on the old one (reasoning text grows). */
    const putBlock = (next: Block, merge?: (old: Block) => Block) =>
      later(() => setBlocks((all) => {
        const list = all[id] ?? [];
        const i = list.findIndex((b) => b.kind === next.kind && b.id === next.id);
        return {
          ...all,
          [id]: i === -1 ? [...list, next] : list.map((b, j) => (j === i ? (merge ? merge(b) : next) : b)),
        };
      }));
    const fail = (message: string, detail?: string) => {
      flushNow();
      setTraces(({ [id]: _drop, ...rest }) => rest);
      setBlocks(({ [id]: _gone, ...rest }) => rest);
      // the same message goes into the chat itself, under the question, with a Retry button
      setErrors((e) => ({ ...e, [id]: { message, detail } }));
      toast.error(message, {
        action: {
          label: "Retry",
          onClick: () => void run(targetChatId, text, id),
        },
      });
    };
    /** After Stop: nothing is left spinning. */
    const markStopped = () => {
      flushNow();
      setTraces((t) => ({
        ...t,
        [id]: (t[id] ?? []).map((s) =>
          s.status === "running" ? { ...s, status: "done" as const, durationMs: s.startedAt ? Date.now() - s.startedAt : undefined, detail: "stopped by you" } : s,
        ),
      }));
      setBlocks((all) => ({
        ...all,
        [id]: (all[id] ?? []).map((b) =>
          b.kind === "tool" && (b.status === "running" || b.status === "queued")
            ? { ...b, status: "stopped" as const }
            : b.kind === "reasoning" && !b.done
              ? { ...b, done: true, durationMs: b.durationMs ?? 0 }
              : b,
        ),
      }));
    };

    let handedOff = false;
    try {
      const res = await fetch(`/api/chef/${targetChatId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: id, text }),
        signal: ac.signal,
      });
      if (res.status === 401 || res.status === 429) {
        // not signed in / too many questions: the question is not taken, so it leaves the chat again
        const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
        setLocal((l) => l.filter((m) => m.id !== id));
        setTraces(({ [id]: _drop, ...rest }) => rest);
        if (res.status === 401) {
          toast.error("You need to log in first.", {
            description: "Sign in to chat with the chef.",
            action: { label: "Log in", onClick: () => window.location.assign("/auth") },
          });
        } else {
          toast.warning(body?.error ?? "You're sending messages too fast. Please wait a moment.", {
            ...(body?.code === "BUDGET" ? {} : { description: "Limit: 5 messages per minute." }),
          });
        }
        return;
      }
      if (res.status === 409) {
        const refusal = (await res.json().catch(() => null)) as { code?: string } | null;
        if (refusal?.code === "TURN_BUSY") {
          // the last answer is still being saved: wait for the server to say so, then send this same message again
          await waitReady(targetChatId, ac.signal);
          if (ac.signal.aborted) {
            markStopped();
            return;
          }
          handedOff = true;
          return await run(targetChatId, text, id);
        }
        // an approval card is still open: the question is not taken
        setLocal((l) => l.filter((m) => m.id !== id));
        setTraces(({ [id]: _drop, ...rest }) => rest);
        toast.warning("Confirm or deny the agent run first.", { description: "Your question was not sent." });
        return;
      }
      if (!res.ok || !res.body) {
        const err = (await res.json().catch(() => null)) as { error?: string; detail?: string; code?: string } | null;
        if (err?.code === "SERVER_BUSY" || err?.code === "MEMORY_BUSY") {
          const busyText = err.error ?? "Server is busy, please try again.";
          // a question already in the chat (Retry) stays there with its Retry button
          if (retryId) return fail(busyText);
          // a new one was refused before anything was saved: it leaves the chat and goes back into the input box
          setLocal((l) => l.filter((m) => m.id !== id));
          setTraces(({ [id]: _drop, ...rest }) => rest);
          toast.warning(busyText, { description: "Your message is still in the box." });
          return "not_taken";
        }
        fail(err?.error ?? (res.status === 401 ? "Please sign in again." : "Couldn't reach the chef. Please try again."), err?.detail);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const frames = buf.split(/\r?\n\r?\n/);
        buf = frames.pop() ?? "";
        for (const frame of frames) {
          const event = /^event: (.*)$/m.exec(frame)?.[1];
          const data = /^data: (.*)$/m.exec(frame)?.[1];
          if (!event || !data) continue;
          const payload = JSON.parse(data);
          if (event === "usage") {
            const used = payload as TurnTokens;
            meter.current.total = used.total;
            meter.current.chars = 0; // the server figure now covers what was streamed
            later(() => setTokens((t) => ({ ...t, [id]: used })));
          }
          if (event === "expected") {
            meter.current.total = (payload as { total: number }).total;
            meter.current.chars = 0;
          }
          if (event === "token" || event === "reasoning") meter.current.chars += (payload as { text: string }).text.length;
          if (event === "trace") setStep(payload as Step);
          if (event === "reasoning") {
            const { id: rid, text: chunkText } = payload as { id: string; text: string };
            putBlock({ kind: "reasoning", id: rid, text: chunkText, done: false }, (old) =>
              old.kind === "reasoning" ? { ...old, text: old.text + chunkText } : old,
            );
          }
          if (event === "reasoning_end") {
            const { id: rid, durationMs } = payload as { id: string; durationMs: number };
            putBlock({ kind: "reasoning", id: rid, text: "", done: true, durationMs }, (old) =>
              old.kind === "reasoning" ? { ...old, done: true, durationMs } : old,
            );
          }
          if (event === "tool") {
            const p = payload as Omit<Extract<Block, { kind: "tool" }>, "kind">;
            // the live timer starts the first time the tool runs and is kept across its retry
            putBlock({ kind: "tool", ...p, startedAt: p.status === "running" ? Date.now() : undefined }, (old) =>
              old.kind === "tool" ? { ...old, ...p, startedAt: old.startedAt ?? (p.status === "running" ? Date.now() : undefined) } : old,
            );
          }
          if (event === "notice") {
            const p = payload as { level?: "warning" | "info" | "loading" | "done"; id?: string; title: string; description?: string };
            const opts = { description: p.description, ...(p.id ? { id: p.id } : {}) };
            if (p.level === "done") toast.dismiss(p.id);
            else if (p.level === "loading") toast.loading(p.title, opts);
            else (p.level === "info" ? toast.info : toast.warning)(p.title, opts);
          }
          if (event === "proposal") {
            const p = payload as { agentNames: string[]; totalCredits: number; enough: boolean };
            toast.info(`Approval needed: run ${p.agentNames.join(" and ")}?`, {
              description: p.enough
                ? p.totalCredits > 0
                  ? `${p.totalCredits} credits will be held. Confirm or deny in the chat.`
                  : "Nothing is held until you choose how many. Confirm or deny in the chat."
                : "Your wallet is too low for this run.",
            });
          }
          if (event === "agents") {
            const p = payload as Omit<Extract<Block, { kind: "agents" }>, "kind">;
            putBlock({ kind: "agents", ...p });
          }
          if (event === "skills") {
            const p = payload as Omit<Extract<Block, { kind: "skills" }>, "kind">;
            putBlock({ kind: "skills", ...p });
          }
          if (event === "mode") {
            const p = payload as Omit<Extract<Block, { kind: "mode" }>, "kind">;
            putBlock({ kind: "mode", ...p });
          }
          if (event === "pipeline_pick") {
            const p = payload as Omit<Extract<Block, { kind: "pipeline_pick" }>, "kind">;
            putBlock({ kind: "pipeline_pick", ...p });
          }
          if (event === "pipeline") {
            const p = payload as Omit<Extract<Block, { kind: "pipeline" }>, "kind">;
            // the same pipeline in one message is one chip: a later event (e.g. Run is ready) updates it
            putBlock({ kind: "pipeline", ...p }, (old) => (old.kind === "pipeline" ? { ...old, ...p, runReady: old.runReady || p.runReady } : old));
          }
          if (event === "runs") {
            const p = payload as Omit<Extract<Block, { kind: "runs" }>, "kind">;
            putBlock({ kind: "runs", ...p });
          }
          if (event === "message")
            later(() =>
              setLocal((l) => [
                ...l.filter((m) => m.id !== (payload as ChatMsg).id),
                payload as ChatMsg,
              ]),
            );
          if (event === "token") {
            const { id: replyId, text: chunkText } = payload as {
              id: string;
              text: string;
            };
            later(() => setLocal((l) =>
              l.some((m) => m.id === replyId)
                ? l.map((m) =>
                    m.id === replyId ? { ...m, text: m.text + chunkText } : m,
                  )
                : [
                    ...l,
                    {
                      id: replyId,
                      role: "assistant",
                      kind: "text",
                      text: chunkText,
                      createdAt: Date.now(),
                    },
                  ],
            ));
          }
          if (event === "error") {
            const p = payload as { message?: string; detail?: string };
            fail(p.message ?? "Something went wrong. Please try again.", p.detail);
          }
        }
      }
    } catch {
      if (ac.signal.aborted) markStopped();
      else fail("Connection lost. Please try again.");
    } finally {
      flushNow();
      // a loading toast must not outlive the stream that would have closed it (Stop, lost connection)
      toast.dismiss("pipeline-find");
      toast.dismiss("pipeline-link");
      if (!handedOff) {
        if (inflight.current === ac) inflight.current = null;
        setBusy(false);
        holdUntilSaved(targetChatId);
        if (!ac.signal.aborted) void watchCompaction(targetChatId);
      }
    }
  }, [watchCompaction, waitReady, holdUntilSaved]);

  /**
   * Rewind to just before this user message: the chef's history (LangGraph checkpoint) and the chat both go back,
   * and the message text is returned so the input can be prefilled. Null when it could not rewind.
   */
  const rewind = useCallback(
    async (userMsg: ChatMsg): Promise<string | null> => {
      if (!chatId) return null;
      let res: Response | null = null;
      for (;;) {
        res = await fetch(`/api/chef/${chatId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rewind: { messageId: userMsg.id } }),
        }).catch(() => null);
        // the last answer is still being saved: wait for the server to say so, then rewind
        if (res?.status !== 409 || ((await res.clone().json().catch(() => null)) as { code?: string } | null)?.code !== "TURN_BUSY") break;
        await waitReady(chatId);
      }
      const body = (await res?.json().catch(() => null)) as { ok?: boolean; text?: string; error?: string } | null;
      if (!res?.ok || !body?.ok) {
        toast.error(body?.error ?? "Couldn't rewind. Please try again.");
        return null;
      }
      const gone = messages.filter((m) => m.createdAt >= userMsg.createdAt).map((m) => m.id);
      setHidden((h) => new Set([...h, ...gone]));
      setLocal((l) => l.filter((m) => m.createdAt < userMsg.createdAt));
      setTraces((t) => Object.fromEntries(Object.entries(t).filter(([k]) => !gone.includes(k))));
      setBlocks((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !gone.includes(k))));
      return body.text || userMsg.text;
    },
    [chatId, messages, waitReady],
  );

  /** Send the same question again (same id, so nothing is duplicated). */
  const retry = useCallback(
    (m: ChatMsg) => {
      if (chatId) void send(chatId, m.text, m.id);
    },
    [chatId, send],
  );

  return { messages, traces: allTraces, blocks: allBlocks, tokens: allTokens, meter, errors, busy, saving, compaction, compactionSummary, send, stop, rewind, answer, retry, openProposal };
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Tip label={done ? "Copied" : "Copy"}>
      <button
        type="button"
        aria-label="Copy message"
        onClick={() => {
          navigator.clipboard?.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          });
        }}
        className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </Tip>
  );
}

const fmtSecs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

const fmtMs = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);

/** One step: a live timer from its own start while running; when done, its real time and a code block of what it returned. */

/** Older saved traces may still carry model names: strip them before display. */
const PRIVATE_KEYS = new Set(["model", "tier", "modelKind", "modelErrors"]);
function publicDetail(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(publicDetail);
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).filter(([k]) => !PRIVATE_KEYS.has(k)).map(([k, x]) => [k, publicDetail(x)]));
  return v;
}
/** The answer step is shown as "Working" (older saved traces say "Reply" or "Instant reply …"). */
function publicLabel(label: string): string {
  return label.replace(/^Instant reply\b.*/, "Working").replace(/^Reply$/, "Working").replace(/^(Agent)\s*·.*$/, "$1");
}

function StepLine({ s, tick }: { s: Step; tick: number }) {
  const running = s.status === "running";
  const time = running ? (s.startedAt ? fmtMs(Math.max(0, tick - s.startedAt)) : null) : s.durationMs !== undefined ? fmtMs(s.durationMs) : null;
  const line = (
    <TraceLine status={running ? "running" : s.status === "error" ? "error" : undefined}>
      <TraceIcon>{running ? <ThinkingMatrix /> : <Check />}</TraceIcon>
      <TraceTitle>{running ? `${publicLabel(s.label)}…` : publicLabel(s.label)}</TraceTitle>
      {time && <TraceDescription>{time}</TraceDescription>}
    </TraceLine>
  );
  // the answer step ("Working", saved before as "Reply") never shows a details card, in new or older chats
  if (running || s.detail === undefined || s.id === "reply") return line;
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock size="sm" className="border-0 bg-muted/60 dark:bg-muted/40">
          <CodeBlockHeader>
            <CodeBlockTitle>{s.id === "check" ? "Guard result" : "Details"}</CodeBlockTitle>
          </CodeBlockHeader>
          <CodeBlockContent wrap className="max-h-44 overflow-y-auto">{typeof s.detail === "string" ? s.detail : JSON.stringify(publicDetail(s.detail), null, 2)}</CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** Live steps while the chef works (each with its own real timer), folded into "Processed in N steps" when done. */
function StepTrace({ steps, pending, phase, children }: { steps: Step[]; pending: boolean; phase?: ChefPhase | null; children?: ReactNode }) {
  const stepRunning = steps.some((s) => s.status === "running");
  // the turn is live until the chef is done answering, even when every step is already ticked (it may still be typing)
  const running = stepRunning || pending || !!phase;
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const iv = setInterval(() => setTick(Date.now()), 250);
    return () => clearInterval(iv);
  }, [running]);
  // One tree for the whole turn (running and done), so nothing remounts when the answer lands. Open while it works and
  // folded when done, until the user opens or closes it: their choice is kept (trace-state) and wins from then on.
  const [open, setOpen] = useTraceOpen("steps", running);
  const total = steps.reduce((m, s) => m + (s.durationMs ?? 0), 0);
  const current = steps.find((s) => s.status === "running");
  const failed = steps.some((s) => s.status === "error");
  return (
    <Trace>
      <TraceCollapsible open={open} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger>
          <TraceLine status={running ? "running" : failed ? "error" : undefined}>
            <TraceIcon>{phase ? <PixelStatus phase={phase} /> : running ? <ThinkingMatrix /> : <Check />}</TraceIcon>
            <TraceTitle>
              {running
                ? phase && phase !== "thinking"
                  ? PHASE_LABEL[phase]
                  : (current?.label ?? (phase ? PHASE_LABEL[phase] : "Working"))
                : `Processed in ${steps.length} step${steps.length === 1 ? "" : "s"}`}
            </TraceTitle>
            {!running && total > 0 && <TraceDescription>{fmtMs(total)}</TraceDescription>}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {steps.map((s) => (
              <StepLine key={s.id} s={s} tick={tick} />
            ))}
            {children}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

/** A failed turn, in the chat: what happened in plain words and a Retry button (also on a chat reloaded with no reply). */
function ErrorBubble({ message, detail, onRetry, disabled }: { message: string; detail?: string; onRetry: () => void; disabled?: boolean }) {
  return (
    <Message>
      <MessageContent>
        <div role="alert" className="flex max-w-md flex-col gap-2 rounded-2xl border border-destructive/25 bg-destructive/5 px-3.5 py-3">
          <div className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-destructive" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-[12px] font-medium leading-snug text-foreground">The chef couldn&apos;t answer</p>
              <p className="text-[12px] leading-relaxed text-muted-foreground">{message}</p>
              {detail && <p className="mt-1 break-words font-mono text-[10px] leading-snug text-muted-foreground/80">{detail}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            disabled={disabled}
            className="inline-flex h-7 w-fit items-center gap-1.5 rounded-lg border bg-background px-2.5 text-[12px] font-medium transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
          >
            <RotateCcw className="size-3" />
            Retry
          </button>
        </div>
      </MessageContent>
    </Message>
  );
}

const iconBtn =
  "inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

/**
 * Under a finished reply: time taken, copy, rewind, like and dislike. A vote is saved to Convex (chef_feedback) in the
 * background: the button flips at once and nothing waits on the save; a failed save is only logged.
 */
function ReplyFooter({
  m,
  used,
  chatId,
  savedVote,
  onRewind,
}: {
  m: ChatMsg;
  /** Tokens this turn used. */
  used?: TurnTokens;
  chatId?: string | null;
  savedVote?: "up" | "down";
  onRewind?: () => void;
}) {
  const [vote, setVoteState] = useState<"up" | "down" | null>(savedVote ?? null);
  // the saved vote arrives after the first render (reload): adopt it unless the user already clicked
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current && savedVote) setVoteState(savedVote);
  }, [savedVote]);
  const saveVote = useMutation(api.chefFeedback.vote);
  const setVote = (next: "up" | "down" | null) => {
    touched.current = true;
    setVoteState(next);
    if (!chatId) return;
    void saveVote({ chatId, messageId: m.id, vote: next, replyText: m.text.slice(0, 20_000) }).catch((e) =>
      console.warn("[chef] saving the vote failed:", e instanceof Error ? e.message : e),
    );
  };
  return (
    <MessageFooter className="mt-1 gap-1">
      {m.durationMs !== undefined && (
        <span className="mr-1 tabular-nums">{fmtSecs(m.durationMs)}</span>
      )}
      {m.durationMs !== undefined && used && (
        <span
          className="mr-1 tabular-nums"
          title={`${used.input.toLocaleString()} input (${used.cached.toLocaleString()} cached) · ${used.output.toLocaleString()} output`}
        >
          · {fmtTokens(used.total)} tokens
        </span>
      )}
      <CopyButton text={m.text} />
      {onRewind && (
        <Tip label="Rewind to before this message">
          <button type="button" aria-label="Rewind to before this message" onClick={onRewind} className={iconBtn}>
            <RotateCcw className="size-3.5" />
          </button>
        </Tip>
      )}
      <Tip label="Good response">
        <button
          type="button"
          aria-label="Like"
          aria-pressed={vote === "up"}
          onClick={() => setVote(vote === "up" ? null : "up")}
          className={`${iconBtn} ${vote === "up" ? "text-foreground" : ""}`}
        >
          <ThumbsUp className={`size-3.5 ${vote === "up" ? "fill-current" : ""}`} />
        </button>
      </Tip>
      <Tip label="Bad response">
        <button
          type="button"
          aria-label="Dislike"
          aria-pressed={vote === "down"}
          onClick={() => setVote(vote === "down" ? null : "down")}
          className={`${iconBtn} ${vote === "down" ? "text-foreground" : ""}`}
        >
          <ThumbsDown className={`size-3.5 ${vote === "down" ? "fill-current" : ""}`} />
        </button>
      </Tip>
    </MessageFooter>
  );
}

/**
 * What the chef is doing on the current turn, for the live status icon (trace header and composer):
 * building while a pipeline tool or a skill load runs, responding once reply text is streaming, thinking otherwise.
 */
export function chefPhase(messages: ChatMsg[], blocks: Record<string, Block[]>, busy: boolean): ChefPhase | null {
  if (!busy) return null;
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUser) return "thinking";
  // the tool running now decides the animation: search, read, or build
  const live = (blocks[lastUser.id] ?? []).filter((b): b is Extract<Block, { kind: "tool" }> => b.kind === "tool" && (b.status === "running" || b.status === "queued"));
  const has = (names: string[]) => live.some((b) => names.includes(b.name));
  if (live.some((b) => (b.name.startsWith("pipeline_") && b.name !== "pipeline_find_agents" && b.name !== "pipeline_results") || b.name === "load_skill" || b.name === "propose_run")) return "building";
  if (has(["find_agents", "find_skills", "pipeline_find_agents"])) return "searching";
  if (has(["get_agent_details", "list_my_runs", "get_run_results", "pipeline_results"])) return "reading";
  const last = messages.at(-1);
  if (last && last.role === "assistant" && last.text.trim()) return "responding";
  return "thinking";
}

const PHASE_LABEL: Record<ChefPhase, string> = {
  thinking: "Thinking…",
  searching: "Searching agents…",
  reading: "Reading the details…",
  building: "Building…",
  responding: "Writing the reply…",
};

export function ChefMessages({
  chatId,
  messages,
  traces,
  blocks,
  tokens,
  busy,
  errors,
  compaction,
  compactionSummary = "",
  onRetry,
  onSelectAgent,
  onAnswer,
  onRewind,
  rewindDisabled,
  wide = false,
}: {
  /** Split view (pipeline panel open): use the whole column, no centred max width. */
  wide?: boolean;
  chatId: string | null;
  /** Approve or deny on a run approval card. */
  onAnswer: (a: HitlAnswer) => Promise<boolean>;
  messages: ChatMsg[];
  traces: Record<string, Step[]>;
  blocks: Record<string, Block[]>;
  tokens: Record<string, TurnTokens>;
  busy: boolean;
  /** Failed turns by user message id. */
  errors: Record<string, { message: string; detail?: string }>;
  /** Background compaction state (UI only): a small chip under the messages. */
  compaction?: "idle" | "running" | "done";
  /** The summary the agent reads after the last compaction: shown when the "compacted" note is opened. */
  compactionSummary?: string;
  /** Send a failed question again. */
  onRetry: (userMsg: ChatMsg) => void;
  /** The user confirmed an agent in the picker: send this as their message. */
  onSelectAgent: (message: string) => void;
  /** Rewind to just before the user message that led to this reply. */
  onRewind?: (userMsg: ChatMsg) => void;
  /** e.g. an approval card is open: rewinding is blocked until it is answered. */
  rewindDisabled?: boolean;
}) {
  const last = messages.at(-1);
  // the live status of the current turn, shown on its trace header even when the trace is folded
  const phase = chefPhase(messages, blocks, busy);
  const activeUserId = [...messages].reverse().find((m) => m.role === "user")?.id;
  /** This user's saved thumbs in this chat (messageId -> vote), so a reload shows them. */
  const votes = useQuery(api.chefFeedback.forChat, chatId ? { chatId } : "skip");
  // checking / reasoning and nothing said back yet
  const waiting = busy && last?.role === "user";
  const end = useRef<HTMLDivElement>(null);
  useFollowBottom(end, [messages, traces, blocks, waiting]);

  /** The user message each reply answers. */
  const askedBy = useMemo(() => {
    const map = new Map<string, ChatMsg>();
    let lastUser: ChatMsg | undefined;
    for (const m of messages) {
      if (m.role === "user") lastUser = m;
      else if (lastUser) map.set(m.id, lastUser);
    }
    return map;
  }, [messages]);

  return (
    <div className={`flex w-full flex-col gap-1.5! px-1 pb-4 -mt-4! ${wide ? "" : "mx-auto max-w-4xl"}`}>
      {messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="flex flex-col gap-2!">
            <Message align="end">
              <MessageContent>
                <Bubble align="end" variant="muted">
                  <BubbleContent className="rounded-3xl px-4 py-2.5 text-[13px]">
                    {m.text}
                  </BubbleContent>
                </Bubble>
                <MessageFooter className="gap-1.5">
                  <CopyButton text={m.text} />
                  <span className="tabular-nums">{fmtTime(m.createdAt)}</span>
                </MessageFooter>
              </MessageContent>
            </Message>
            {/* tools and thinking live under the "Processed in N steps" parent; pickers and tables stay below it */}
            {traces[m.id] ? (
              <TraceScope.Provider value={m.id}>
                <StepTrace steps={traces[m.id]} pending={waiting && m.id === last?.id && !blocks[m.id]?.length} phase={m.id === activeUserId ? phase : null}>
                  {blocks[m.id]?.length ? <ChefBlocks blocks={blocks[m.id]} onConfirm={onSelectAgent} part="process" /> : null}
                </StepTrace>
              </TraceScope.Provider>
            ) : blocks[m.id]?.length ? (
              <TraceScope.Provider value={m.id}>
                <ChefBlocks blocks={blocks[m.id]} onConfirm={onSelectAgent} part="process" />
              </TraceScope.Provider>
            ) : null}
            {blocks[m.id]?.length ? <ChefBlocks blocks={blocks[m.id]} onConfirm={onSelectAgent} part="content" /> : null}
            {errors[m.id] ? (
              <ErrorBubble message={errors[m.id].message} detail={errors[m.id].detail} onRetry={() => onRetry(m)} disabled={busy} />
            ) : m.id === last?.id && !busy && (!traces[m.id] || traces[m.id].some((s) => s.status === "error")) ? (
              // a reloaded chat whose last question never got a reply
              <ErrorBubble message="No reply came back for this question. Please try again." onRetry={() => onRetry(m)} disabled={busy} />
            ) : null}
          </div>
        ) : m.kind === "proposal" ? (
          m.proposal && chatId ? (
            <div key={m.id} className="w-full max-w-xl">
              <RunProposalCard p={m.proposal} chatId={chatId} onAnswer={onAnswer} />
            </div>
          ) : null
        ) : (
          <Message key={m.id}>
            <MessageContent>
              <Bubble variant="ghost">
                <BubbleContent className="text-[12px] leading-relaxed">
                  <ChefMarkdown>{m.text}</ChefMarkdown>
                </BubbleContent>
              </Bubble>
              {m.kind === "run_done" && m.runId && <RunDoneActions runId={m.runId} />}
              {/* shown the moment the reply is final (it carries its time), not when the connection closes */}
              {m.kind !== "run_done" && !(busy && m.id === last?.id && m.durationMs === undefined) && (
                <ReplyFooter
                  m={m}
                  used={tokens[askedBy.get(m.id)?.id ?? ""]}
                  chatId={chatId}
                  savedVote={votes?.[m.id]}
                  onRewind={
                    onRewind && !busy && !rewindDisabled && askedBy.get(m.id)
                      ? () => onRewind(askedBy.get(m.id) as ChatMsg)
                      : undefined
                  }
                />
              )}
            </MessageContent>
          </Message>
        ),
      )}
      {compaction === "running" && (
        <div role="status" aria-live="polite" className="mx-auto my-2 w-full max-w-sm">
          <div className="mb-1.5 text-center text-xs text-muted-foreground">Compacting earlier messages so the chat stays fast…</div>
          <div className="h-1 overflow-hidden rounded-full bg-violet-100 dark:bg-violet-950">
            <div className="h-full w-1/3 animate-[chef-compact_1.2s_ease-in-out_infinite] rounded-full bg-violet-500" />
          </div>
          <style>{`@keyframes chef-compact { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }`}</style>
        </div>
      )}
      {compaction === "done" && (
        <details role="status" aria-live="polite" className="group mx-auto my-2 w-full max-w-2xl rounded-lg border border-violet-200 bg-violet-50/60 text-xs dark:border-violet-900 dark:bg-violet-950/30">
          <summary className="flex cursor-pointer list-none items-center justify-center gap-2 px-3 py-2 text-muted-foreground">
            <Check className="size-3.5 text-violet-600" />
            Earlier messages compacted
            {compactionSummary && <span className="text-violet-700 underline-offset-2 group-open:hidden hover:underline dark:text-violet-300">See what Chef remembers</span>}
          </summary>
          {compactionSummary && (
            <div className="whitespace-pre-wrap border-t border-violet-200 px-4 py-3 leading-relaxed text-foreground dark:border-violet-900">{compactionSummary}</div>
          )}
        </details>
      )}
      <div ref={end} />
    </div>
  );
}


/**
 * Keeps the newest text in view while the chef types: eases toward the bottom a little each frame (so it glides
 * instead of jumping on every token) and lets go the moment the user scrolls up to read.
 */
function useFollowBottom(end: React.RefObject<HTMLDivElement | null>, deps: unknown[]) {
  const state = useRef({ raf: 0, stuck: true, el: null as HTMLElement | null, lastTop: 0 });
  useEffect(() => {
    const st = state.current;
    let el: HTMLElement | null = end.current?.parentElement ?? null;
    while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    st.el = el;
    if (!el) return;
    st.lastTop = el.scrollTop;
    const onScroll = () => {
      const up = el.scrollTop < st.lastTop - 2;
      st.lastTop = el.scrollTop;
      const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
      if (up && gap > 80) st.stuck = false;
      else if (gap < 40) st.stuck = true;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [end]);
  useEffect(() => {
    const st = state.current;
    const el = st.el;
    if (!el || !st.stuck || st.raf) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = () => {
      const target = el.scrollHeight - el.clientHeight;
      const gap = target - el.scrollTop;
      if (!st.stuck || gap < 1) {
        st.raf = 0;
        return;
      }
      el.scrollTop += reduce ? gap : Math.max(0.6, gap * 0.09);
      st.lastTop = el.scrollTop;
      st.raf = requestAnimationFrame(step);
    };
    st.raf = requestAnimationFrame(step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => () => cancelAnimationFrame(state.current.raf), []);
}
