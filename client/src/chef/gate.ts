import { Ratelimit } from "@upstash/ratelimit";
import { getRedis } from "@/lib/redis/client";
import { getToken } from "@/lib/auth-server";
import { type Session, SessionUnavailable, verifySessionToken } from "./session";
import { isTestingMode, TESTING_USER_ID } from "./testing";

/** Questions one user may send the chef per window. Approval answers (resume) are not counted. */
export const CHEF_LIMIT = 5;
export const CHEF_WINDOW = "60 s";

export type ChefGate = { ok: true; token: string; userId: string; email?: string; testing: boolean } | { ok: false; response: Response };

/**
 * Gate in front of the chef route: only a signed-in user gets through (guests and missing sessions get 401 with
 * code LOGIN_REQUIRED, which the browser turns into a "log in first" toast).
 */
export async function chefAuth(): Promise<ChefGate> {
  const token = await getToken();
  let session: Session | null = null;
  try {
    // the user id decides the chat memory, the limits and the budget, so the token's signature is checked here
    session = token ? await verifySessionToken(token) : null;
  } catch (e) {
    if (!(e instanceof SessionUnavailable)) throw e;
    console.error("[chef] could not fetch the session keys:", e.message);
    return { ok: false, response: Response.json({ error: "Couldn't check your sign-in. Please try again.", code: "AUTH_UNAVAILABLE" }, { status: 503 }) };
  }
  if (!token || !session) {
    // dev testing mode: a guest may talk to the chef (nothing is saved for them)
    if (isTestingMode()) return { ok: true, token: "", userId: TESTING_USER_ID, testing: true };
    return { ok: false, response: Response.json({ error: "You need to log in first.", code: "LOGIN_REQUIRED" }, { status: 401 }) };
  }
  return { ok: true, token, userId: session.userId, email: session.email, testing: false };
}

let limiter: Ratelimit | null | undefined;
function getLimiter(): Ratelimit | null {
  if (limiter !== undefined) return limiter;
  const redis = getRedis();
  limiter = redis
    ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(CHEF_LIMIT, CHEF_WINDOW), prefix: "rl:chef", analytics: false })
    : null;
  return limiter;
}

/**
 * 5 questions per minute per user (sliding window, Upstash). Returns a 429 response when over the limit, else null.
 * If Redis is down or not configured the request is let through (and logged): the chef stays up, only the cap is lost.
 */
export async function chefRateLimit(userId: string): Promise<Response | null> {
  const rl = getLimiter();
  if (!rl) return null; // rate limiting is off when the Upstash env vars are not set
  try {
    const r = await rl.limit(userId);
    if (r.success) return null;
    const retryAfter = Math.max(1, Math.ceil((r.reset - Date.now()) / 1000));
    return Response.json(
      { error: `You're sending messages too fast. Try again in ${retryAfter}s.`, code: "RATE_LIMITED", retryAfter },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  } catch (e) {
    console.error("[chef] rate limiter failed, letting the request through:", e instanceof Error ? e.message : e);
    return null;
  }
}
