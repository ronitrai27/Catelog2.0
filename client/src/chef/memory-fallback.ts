/** Postgres could not be reached and temporary memory is not allowed: the user is asked to try again. */
export class MemoryBusyError extends Error {
  code = "MEMORY_BUSY";
  constructor(cause: unknown) {
    super(`chat memory is unavailable: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "MemoryBusyError";
  }
}

/**
 * FALLBACK_TEMPORARY_MEMORY: what Chef does when Postgres does not answer.
 *  - true:  it keeps answering from this server's memory, which is lost on restart, so it may forget the chat
 *  - false: the user sees "Chef is busy, please try again" and nothing is forgotten silently
 * Not set (or not a yes/no value): false in production, true elsewhere.
 */
export function temporaryMemoryAllowed(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.FALLBACK_TEMPORARY_MEMORY ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(v)) return true;
  if (["false", "0", "no", "off"].includes(v)) return false;
  return env.NODE_ENV !== "production";
}

/** Runs a database call again after a connection problem, then gives up with MemoryBusyError. Other errors pass through. */
export async function withRetries<T>(call: () => Promise<T>, tries: number, isConnection: (e: unknown) => boolean, waitMs = 250): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      if (!isConnection(e)) throw e;
      if (attempt >= tries) throw new MemoryBusyError(e);
      await new Promise((r) => setTimeout(r, waitMs * attempt * (0.5 + Math.random())));
    }
  }
}
