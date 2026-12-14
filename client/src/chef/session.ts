/**
 * Checks that a session token was really signed by the auth server. `getToken()` with its cookie cache only reads the
 * cookie, so anything the server itself decides from the user id (rate limit, budget, chat memory, admin) must go
 * through here first. The public keys are fetched once and reused: a check costs well under a millisecond.
 */
export type Session = { userId: string; email?: string; emailVerified?: boolean };

/** The keys could not be fetched: the caller should ask the user to try again, not treat them as signed out. */
export class SessionUnavailable extends Error {}

const ALGORITHM = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const REFETCH_AFTER_MS = 30_000;

const g = globalThis as unknown as { __jwks?: { keys: Map<string, CryptoKey>; at: number }; __jwksLoading?: Promise<void> };

const decode = (part: string) => Buffer.from(part, "base64url");
const json = (part: string) => JSON.parse(decode(part).toString("utf8")) as Record<string, unknown>;

async function fetchKeys(): Promise<void> {
  const site = process.env.NEXT_PUBLIC_CONVEX_SITE_URL;
  const res = await fetch(`${site}/api/auth/convex/jwks`, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { keys: (JsonWebKey & { kid?: string })[] };
  const keys = new Map<string, CryptoKey>();
  for (const k of body.keys) if (k.kty === "RSA" && k.kid) keys.set(k.kid, await crypto.subtle.importKey("jwk", k, ALGORITHM, false, ["verify"]));
  g.__jwks = { keys, at: Date.now() };
}

export function loadSessionKeys(): Promise<void> {
  g.__jwksLoading ??= fetchKeys().finally(() => {
    g.__jwksLoading = undefined;
  });
  return g.__jwksLoading;
}

/** The signed-in user, or null for a token that is forged, altered, expired or not a token at all. */
export async function verifySessionToken(token: string): Promise<Session | null> {
  const [head, body, signature] = token.split(".");
  if (!head || !body || !signature) return null;
  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = json(head);
    claims = json(body);
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") return null;

  // an unknown key id can mean the keys were rotated; refetching is limited so made-up ids cannot cause a flood
  if (!g.__jwks || (!g.__jwks.keys.has(header.kid) && Date.now() - g.__jwks.at > REFETCH_AFTER_MS)) {
    try {
      await loadSessionKeys();
    } catch (e) {
      if (!g.__jwks) throw new SessionUnavailable(e instanceof Error ? e.message : "keys unavailable");
    }
  }
  const key = g.__jwks?.keys.get(header.kid);
  if (!key) return null;
  if (!(await crypto.subtle.verify(ALGORITHM, key, decode(signature), Buffer.from(`${head}.${body}`)))) return null;

  if (typeof claims.sub !== "string" || typeof claims.exp !== "number" || claims.exp < Date.now() / 1000 - 30) return null;
  return {
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : undefined,
    emailVerified: typeof claims.emailVerified === "boolean" ? claims.emailVerified : undefined,
  };
}
