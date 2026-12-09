import { convexBetterAuthNextJs } from "@convex-dev/better-auth/nextjs";

/** A Convex call rejected because the token is missing, invalid or expired (the cached token is then refreshed once). */
function isAuthError(error: unknown): boolean {
  const data = (error as { data?: { code?: unknown } } | null)?.data;
  if (data && typeof data === "object" && data.code === "UNAUTHENTICATED") return true;
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /unauthenticated|not authenticated|invalid token|token expired|jwt expired|could not verify oidc token/i.test(msg);
}

export const {
  handler,
  preloadAuthQuery,
  isAuthenticated,
  getToken,
  fetchAuthQuery,
  fetchAuthMutation,
  fetchAuthAction,
} = convexBetterAuthNextJs({
  convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL!,
  convexSiteUrl: process.env.NEXT_PUBLIC_CONVEX_SITE_URL!,
  // Read the Convex JWT from the convex_jwt cookie instead of an HTTP call to the Convex site on every request
  // (that call was ~2s of every chef turn from India). The token lives 15 min; it is refreshed once it has less than
  // 5 min left (tolerance -300s), so a chef turn (up to 5 min, saving messages at the end) never holds an expiring one.
  // No cookie, or a token that can't be read: the old HTTP fetch runs, so nothing breaks.
  jwtCache: { enabled: true, expirationToleranceSeconds: -300, isAuthError },
});
