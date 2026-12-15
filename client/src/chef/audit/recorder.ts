import type { AsyncLocalStorage } from "node:async_hooks";
import { sharedStorage } from "../shared-storage";
import { type Batch, writeBatch } from "./db";
import { costUsd, type Usage } from "./pricing";
import { redact, redactText } from "./redact";

/**
 * One recorder per chat request. While the user waits, recording is only an array push: no I/O, no await, and it
 * never throws. `flush()` cleans and writes the rows afterwards (the route calls it from `after()`).
 */
export type ModelCall = {
  purpose: "guard" | "instant" | "agent" | "summary" | "link" | "embedding";
  provider: "openai" | "groq";
  model: string;
  latencyMs: number;
  status: "ok" | "error" | "aborted";
  usage?: Usage;
  /** For a call whose usage never came back (cut off, or the API does not report it): the size of what was sent. */
  sentChars?: number;
  error?: string;
};

type Event = { id: string; at: string; kind: string; data: Record<string, unknown> };
type Call = ModelCall & { id: string; at: string };

/** Rows a failed write could not save wait here for the next one. Bounded: a long outage drops the oldest. */
const MAX_WAITING = 2_000;
const MAX_TRIES = 3;
const g = globalThis as unknown as { __chefAuditWaiting?: { batch: Batch; tries: number }[] };
const waiting = (g.__chefAuditWaiting ??= []);
const size = (b: Batch) => b.audit.length + b.usage.length;

/** What one request has used so far, for the number shown in the chat. */
export type TurnTokens = { total: number; input: number; output: number; cached: number };

export type Sink = (batch: Batch) => Promise<void>;

export class Recorder {
  userId = "";
  /** From the verified session, so the admin page can say who a user id is. */
  email?: string;
  chatId: string | null = null;
  turnId: string | null = null;
  /** The route registers its own flush for a streamed turn. */
  deferred = false;
  readonly tokens: TurnTokens = { total: 0, input: 0, output: 0, cached: 0 };
  /** The route listens while its stream is open, to show the running count. */
  onTokens?: (t: TurnTokens) => void;
  /** The total including the input of a call that has only just been sent (an estimate, for the chat's counter). */
  onExpected?: (total: number) => void;
  private events: Event[] = [];
  private calls: Call[] = [];

  event(kind: string, data: Record<string, unknown> = {}): void {
    this.events.push({ id: crypto.randomUUID(), at: new Date().toISOString(), kind, data });
  }

  /** A call is being sent: its input is in use from now, although its real figure arrives only when it ends. */
  expect(sentChars: number): void {
    try {
      this.onExpected?.(this.tokens.total + Math.ceil(sentChars / 4));
    } catch {
      /* as below: showing the count must never disturb the call */
    }
  }

  call(c: ModelCall): void {
    this.calls.push({ ...c, id: crypto.randomUUID(), at: new Date().toISOString() });
    // the same figures the table will get: reported usage, else an estimate of what was sent (a refused call is free)
    const input = c.usage?.input ?? (c.status === "error" ? 0 : Math.ceil((c.sentChars ?? 0) / 4));
    const output = c.usage?.output ?? 0;
    this.tokens.input += input;
    this.tokens.output += output;
    this.tokens.cached += c.usage?.cached ?? 0;
    this.tokens.total += input + output;
    try {
      this.onTokens?.({ ...this.tokens });
    } catch {
      /* showing the count must never disturb the call that was counted */
    }
  }

  private batch(): Batch {
    const who = { user_id: this.userId, chat_id: this.chatId, turn_id: this.turnId };
    const audit = this.events.splice(0).map((e) => ({ ...who, id: e.id, at: e.at, kind: e.kind, data: redact(e.data) }));
    const usage = this.calls.splice(0).map((c) => {
      // a refused request is not billed; a cut-off one was sent, so its input is estimated (about 4 characters a token)
      const estimated = !c.usage && c.status !== "error";
      const u: Usage | null =
        c.usage ?? (estimated ? { input: Math.ceil((c.sentChars ?? 0) / 4), cached: 0, cacheWrite: 0, output: 0, reasoning: 0 } : null);
      return {
        ...who,
        id: c.id,
        at: c.at,
        purpose: c.purpose,
        provider: c.provider,
        model: c.model,
        input_tokens: u?.input ?? null,
        cached_tokens: u?.cached ?? null,
        cache_write_tokens: u?.cacheWrite ?? null,
        output_tokens: u?.output ?? null,
        reasoning_tokens: u?.reasoning ?? null,
        cost_usd: u ? costUsd(c.model, u) : 0,
        latency_ms: Math.round(c.latencyMs),
        status: c.status,
        estimated,
        error: c.error ? redactText(c.error).slice(0, 300) : null,
      };
    });
    return { audit, usage };
  }

  /** Never throws. A request with no signed-in user is not recorded. */
  async flush(sink: Sink = writeBatch): Promise<void> {
    try {
      if (!this.userId) return;
      const mine = this.batch();
      if (this.email) mine.users = [{ user_id: this.userId, email: this.email }];
      const queue = waiting.splice(0);
      if (size(mine)) queue.push({ batch: mine, tries: 0 });
      for (const item of queue) {
        try {
          await sink(item.batch);
        } catch (e) {
          item.tries++;
          console.error(`[chef:audit] writing ${size(item.batch)} rows failed (try ${item.tries}):`, e instanceof Error ? e.message : e);
          if (item.tries < MAX_TRIES) waiting.push(item);
          else console.error(`[chef:audit] ✗ dropped ${size(item.batch)} rows after ${MAX_TRIES} tries`);
        }
      }
      while (waiting.length && waiting.reduce((n, w) => n + size(w.batch), 0) > MAX_WAITING) {
        console.error(`[chef:audit] ✗ dropped ${size(waiting.shift()!.batch)} old rows (the database has been down too long)`);
      }
    } catch (e) {
      console.error("[chef:audit] flush failed:", e instanceof Error ? e.message : e);
    }
  }
}

export const auditStore: AsyncLocalStorage<Recorder> = sharedStorage("audit");

/** Records a model call against the request that is running, if there is one. Never throws, never waits. */
export function recordCall(c: ModelCall): void {
  auditStore.getStore()?.call(c);
}

export function recordEvent(kind: string, data: Record<string, unknown> = {}): void {
  auditStore.getStore()?.event(kind, data);
}

/** Usage as LangChain reports it (`usage_metadata`). */
export function langchainUsage(u: unknown): Usage | undefined {
  const m = u as { input_tokens?: number; output_tokens?: number; input_token_details?: { cache_read?: number; cache_creation?: number }; output_token_details?: { reasoning?: number } } | undefined;
  if (typeof m?.input_tokens !== "number") return undefined;
  return {
    input: m.input_tokens,
    cached: m.input_token_details?.cache_read ?? 0,
    cacheWrite: m.input_token_details?.cache_creation ?? 0,
    output: m.output_tokens ?? 0,
    reasoning: m.output_token_details?.reasoning ?? 0,
  };
}

/** Usage as the HTTP APIs report it: chat completions (prompt_/completion_) and Decisions (input_). */
export function apiUsage(u: unknown): Usage | undefined {
  const m = u as
    | {
        prompt_tokens?: number;
        completion_tokens?: number;
        input_tokens?: number;
        output_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
        input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
        completion_tokens_details?: { reasoning_tokens?: number };
      }
    | undefined;
  const input = m?.prompt_tokens ?? m?.input_tokens;
  if (typeof input !== "number") return undefined;
  return {
    input,
    cached: m?.prompt_tokens_details?.cached_tokens ?? m?.input_tokens_details?.cached_tokens ?? 0,
    cacheWrite: m?.input_tokens_details?.cache_write_tokens ?? 0,
    output: m?.completion_tokens ?? m?.output_tokens ?? 0,
    reasoning: m?.completion_tokens_details?.reasoning_tokens ?? 0,
  };
}
