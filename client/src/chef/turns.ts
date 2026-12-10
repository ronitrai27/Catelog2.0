/**
 * One turn per chat thread at a time, tracked in this process only (no Redis).
 *
 * The route closes the response at the final answer, but the graph keeps writing its checkpoints for a while after
 * (durability "async"). A message that reads the thread in that window could miss the previous answer or fork the
 * thread. Nothing waits for it inside a request any more:
 *  - the browser keeps Send disabled until GET /api/chef/<chat>/ready says the last turn is saved
 *  - the route refuses a request that still arrives in that window with 409 TURN_BUSY, at once; the browser waits
 *    for /ready and sends again
 */

const g = globalThis as unknown as { __chefTurns?: Map<string, Promise<void>> };
const local = (g.__chefTurns ??= new Map<string, Promise<void>>());

/** Marks a turn as saving until `done` settles. Call once, synchronously, when the turn's stream starts. */
export function beginTurn(threadId: string, done: Promise<void>): void {
  const p = done.catch(() => {});
  local.set(threadId, p);
  void p.finally(() => {
    if (local.get(threadId) === p) local.delete(threadId);
  });
}

/** True while the last turn of this thread is still writing its checkpoints. */
export const isTurnSaving = (threadId: string): boolean => local.has(threadId);

/**
 * Resolves true as soon as the last turn of this thread is saved, false if `maxMs` passes first or the request is
 * aborted (the caller asks again). It waits on the turn itself: nothing polls.
 */
export async function waitUntilSaved(threadId: string, maxMs: number, signal?: AbortSignal): Promise<boolean> {
  const p = local.get(threadId);
  if (!p) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<false>((r) => {
    timer = setTimeout(() => r(false), maxMs);
  });
  const aborted = new Promise<false>((r) => signal?.addEventListener("abort", () => r(false), { once: true }));
  try {
    return await Promise.race([p.then(() => true as const), limit, aborted]);
  } finally {
    clearTimeout(timer);
  }
}
