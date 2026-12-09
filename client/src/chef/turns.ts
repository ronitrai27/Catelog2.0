import { getRedis } from "@/lib/redis/client";

/**
 * One turn per chat thread at a time.
 *
 * The route closes the response at the final answer, but the graph keeps writing its checkpoints for a while after
 * (durability "async"). A message sent in that window would read the thread before the previous answer and its tool
 * results were saved, and could fork the thread. So a new turn waits (capped) until the previous one has finished.
 *
 * Two layers: an in-process map (same server instance) and a Redis marker with a TTL (other instances on Vercel).
 * Rendering is not affected: this only delays when the next turn reads the thread.
 */

/** How long a new turn waits for the previous one at most; after that it goes ahead (and logs it). */
export const TURN_WAIT_MS = 25_000;
/** The Redis marker expires on its own if an instance dies mid-turn. */
const MARKER_TTL_S = 90;
const POLL_MS = 250;

const g = globalThis as unknown as { __chefTurns?: Map<string, Promise<void>> };
const local = (g.__chefTurns ??= new Map<string, Promise<void>>());
const key = (threadId: string) => `chef:turn:${threadId}`;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Waits until the previous turn of this thread has finished, or `maxMs` passed. Never throws.
 * Returns how long it waited, and whether it gave up waiting.
 */
export async function waitForPreviousTurn(threadId: string, maxMs = TURN_WAIT_MS): Promise<{ waitedMs: number; timedOut: boolean }> {
  const started = Date.now();
  const deadline = started + maxMs;
  const prev = local.get(threadId);
  if (prev) {
    const done = await Promise.race([prev.then(() => true), sleep(maxMs).then(() => false)]);
    if (!done) return { waitedMs: Date.now() - started, timedOut: true };
  }
  const redis = getRedis();
  if (redis) {
    try {
      while (Date.now() < deadline) {
        if (!(await redis.exists(key(threadId)))) break;
        await sleep(POLL_MS);
      }
      if (Date.now() >= deadline) return { waitedMs: Date.now() - started, timedOut: true };
    } catch {
      // Redis down: the in-process wait above still holds on this instance
    }
  }
  return { waitedMs: Date.now() - started, timedOut: false };
}

/** Marks a turn as running until `done` settles. Call once the turn starts writing to the thread. */
export function beginTurn(threadId: string, done: Promise<void>): void {
  const p = done.catch(() => {});
  local.set(threadId, p);
  const redis = getRedis();
  redis?.set(key(threadId), "1", { ex: MARKER_TTL_S }).catch(() => {});
  void p.finally(() => {
    if (local.get(threadId) === p) local.delete(threadId);
    redis?.del(key(threadId)).catch(() => {});
  });
}
