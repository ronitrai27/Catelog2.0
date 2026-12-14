import { auditPool, ensureSchema } from "./audit/db";

/**
 * Daily token budget per user, over the last 24 hours of the token ledger. The default is the row for user "*"; a user
 * can have their own. Soft limit: it is checked before a turn, so the turn that crosses it still finishes.
 *
 * The check must not slow the chat: an answer is remembered and refreshed behind the request, so only the first
 * message after a quiet spell reads the database (beside the other checks, with a timeout). If the database does not
 * answer, the message is let through.
 */
export const DEFAULT_DAILY_TOKENS = Number(process.env.CHEF_DAILY_TOKENS) || 200_000;

export type Budget = { used: number; limit: number; enforce: boolean };

const FRESH_MS = 10_000;
const USABLE_MS = 60_000;
const WAIT_MS = 1_500;
const g = globalThis as unknown as { __chefBudgets?: Map<string, { at: number; value: Budget }> };
const cache = (g.__chefBudgets ??= new Map());

export const isOver = (b: Budget | null): boolean => !!b && b.enforce && b.used >= b.limit;

async function read(userId: string): Promise<Budget | null> {
  const db = auditPool();
  if (!db) return null;
  await ensureSchema();
  const r = await db.query<{ used: string; own: string | null; def: string | null; enforce: boolean | null }>(
    `select
       (select coalesce(sum(coalesce(input_tokens,0) + coalesce(output_tokens,0)), 0) from chef_llm_usage
         where user_id = $1 and at > now() - interval '24 hours') as used,
       (select daily_tokens from chef_budget where user_id = $1) as own,
       (select daily_tokens from chef_budget where user_id = '*') as def,
       (select enforce from chef_budget where user_id = '*') as enforce`,
    [userId],
  );
  const row = r.rows[0];
  const value = { used: Number(row.used), limit: Number(row.own ?? row.def ?? DEFAULT_DAILY_TOKENS), enforce: row.enforce ?? true };
  cache.set(userId, { at: Date.now(), value });
  if (cache.size > 5_000) cache.delete(cache.keys().next().value as string);
  return value;
}

const safeRead = (userId: string) =>
  read(userId).catch((e) => {
    console.error("[chef:budget] check failed, letting the message through:", e instanceof Error ? e.message : e);
    return null;
  });

export async function budgetFor(userId: string): Promise<Budget | null> {
  const hit = cache.get(userId);
  const age = hit ? Date.now() - hit.at : Infinity;
  // someone at their limit is always re-read, so raising the budget works at once
  if (hit && age < USABLE_MS && !isOver(hit.value)) {
    if (age > FRESH_MS) void safeRead(userId);
    return hit.value;
  }
  return Promise.race([safeRead(userId), new Promise<null>((r) => setTimeout(() => r(null), WAIT_MS))]);
}

/** Adds a finished turn to the remembered figure, so the next message sees it before the database is read again. */
export function addUsage(userId: string, tokens: number): void {
  const hit = cache.get(userId);
  if (hit) hit.value = { ...hit.value, used: hit.value.used + tokens };
}

/** After an admin changes a budget. */
export const clearBudgetCache = () => cache.clear();
