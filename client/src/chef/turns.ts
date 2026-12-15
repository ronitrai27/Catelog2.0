import { getRedis } from "@/lib/redis/client";

/**
 * One turn per chat thread at a time, across every server.
 *
 * The route closes the response at the final answer, but the graph keeps writing its checkpoints for a while after
 * (durability "async"). A message that reads the thread in that window could miss the previous answer or fork the
 * thread, so the turn holds a lock from before the thread is read until its last checkpoint is saved:
 *  - the browser keeps Send disabled until GET /api/chef/<chat>/ready says the last turn is saved
 *  - the route refuses a request that still arrives in that window with 409 TURN_BUSY, at once; the browser waits
 *    for /ready and sends again
 *
 * The lock is a Redis key with a short life that the holder keeps renewing, so a server that dies frees the chat by
 * itself within LEASE_MS. Each turn writes its own token and only removes the key while it still holds that token.
 * If Redis is missing, slow or down, the lock still works inside this process (the chat stays up, like the rate limit).
 */

export const LEASE_MS = 30_000;
const RENEW_MS = 10_000;
/** A Redis that has not answered by now is treated as down for this call. */
const REDIS_WAIT_MS = 1_500;
/** How often /ready looks again when the turn runs on another server. */
const POLL_MS = 750;

/** The three Redis operations the lock needs (a small interface, so tests can stand in for Redis). */
export interface TurnStore {
  acquire(key: string, token: string, ttlMs: number): Promise<boolean>;
  renew(key: string, token: string, ttlMs: number): Promise<boolean>;
  release(key: string, token: string): Promise<void>;
  held(key: string): Promise<boolean>;
}

export type TurnLease = { release(): void };

const RENEW_LUA = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("pexpire", KEYS[1], ARGV[2]) else return 0 end`;
const RELEASE_LUA = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

function redisStore(): TurnStore | null {
  const redis = getRedis();
  if (!redis) return null;
  return {
    acquire: async (key, token, ttlMs) => (await redis.set(key, token, { nx: true, px: ttlMs })) === "OK",
    renew: async (key, token, ttlMs) => Number(await redis.eval(RENEW_LUA, [key], [token, String(ttlMs)])) === 1,
    release: async (key, token) => void (await redis.eval(RELEASE_LUA, [key], [token])),
    held: async (key) => (await redis.exists(key)) === 1,
  };
}

const keyOf = (threadId: string) => `chef:turn:${threadId}`;
const TIMED_OUT = Symbol("timed out");
const within = <T>(p: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<typeof TIMED_OUT>((r) => (timer = setTimeout(() => r(TIMED_OUT), ms)))]).finally(() => clearTimeout(timer));
};
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createTurns(store: () => TurnStore | null, local = new Map<string, Promise<void>>()) {
  /** Starts a turn on this thread, or returns null when one is still running or saving. Never throws. */
  async function acquireTurn(threadId: string): Promise<TurnLease | null> {
    if (local.has(threadId)) return null;
    let finish!: () => void;
    const done = new Promise<void>((r) => (finish = r));
    local.set(threadId, done); // synchronous, so two requests on this server can never both pass
    const free = () => {
      if (local.get(threadId) === done) local.delete(threadId);
      finish();
    };

    const redis = store();
    const key = keyOf(threadId);
    const token = crypto.randomUUID();
    let shared = false;
    if (redis) {
      const asked = redis.acquire(key, token, LEASE_MS);
      try {
        const got = await within(asked, REDIS_WAIT_MS);
        if (got === false) {
          free();
          return null;
        }
        if (got === TIMED_OUT) {
          console.error("[chef:turns] Redis is slow, locking this chat on this server only");
          // it may still succeed later: take it back, so it cannot block the chat's next message
          void asked.then((late) => (late ? redis.release(key, token) : undefined)).catch(() => {});
        } else shared = true;
      } catch (e) {
        console.error("[chef:turns] Redis failed, locking this chat on this server only:", message(e));
      }
    }

    const renewing = shared
      ? setInterval(() => void redis!.renew(key, token, LEASE_MS).catch((e) => console.error("[chef:turns] renewing the lock failed:", message(e))), RENEW_MS)
      : undefined;
    renewing?.unref?.();

    let released = false;
    return {
      release() {
        if (released) return;
        released = true;
        clearInterval(renewing);
        if (!shared) return free();
        // this server's copy goes last: /ready here must not answer before another server could take the lock
        void within(redis!.release(key, token), REDIS_WAIT_MS)
          .catch((e) => console.error("[chef:turns] releasing the lock failed, it expires by itself:", message(e)))
          .finally(free);
      },
    };
  }

  /**
   * Resolves true as soon as the last turn of this thread is saved, false if `maxMs` passes first or the request is
   * aborted (the caller asks again). A turn on this server is awaited directly; one on another server is polled.
   */
  async function waitUntilSaved(threadId: string, maxMs: number, signal?: AbortSignal): Promise<boolean> {
    const deadline = Date.now() + maxMs;
    const left = () => deadline - Date.now();
    const aborted = new Promise<typeof TIMED_OUT>((r) => {
      if (signal?.aborted) r(TIMED_OUT);
      signal?.addEventListener("abort", () => r(TIMED_OUT), { once: true });
    });
    const here = local.get(threadId);
    if (here) return (await within(Promise.race([here.then(() => true as const), aborted]), maxMs)) === true;

    const redis = store();
    if (!redis) return true;
    while (!signal?.aborted && left() > 0) {
      try {
        // no answer: do not keep the user's Send button locked because of Redis
        if ((await within(redis.held(keyOf(threadId)), REDIS_WAIT_MS)) !== true) return true;
      } catch {
        return true;
      }
      await within(aborted, Math.min(POLL_MS, Math.max(0, left())));
    }
    return false;
  }

  return { acquireTurn, waitUntilSaved };
}

// on globalThis: the route handlers are separate bundles and must share this server's map
const g = globalThis as unknown as { __chefTurns?: Map<string, Promise<void>> };
export const { acquireTurn, waitUntilSaved } = createTurns(redisStore, (g.__chefTurns ??= new Map<string, Promise<void>>()));
