/**
 * USD per 1M tokens, standard tier, from the providers' pricing pages on 2026-12-14. A price change needs an edit here
 * (the admin page will take this over). The cost is stored with each call, so old rows keep the price they had.
 */
type Price = { input: number; cached: number; cacheWrite?: number; output: number };

const PRICES: Record<string, Price> = {
  "gpt-5.4-mini": { input: 0.75, cached: 0.075, output: 4.5 },
  "gpt-6-luna": { input: 0.1, cached: 0.01, cacheWrite: 0.125, output: 0.5 },
  "openai/gpt-oss-120b": { input: 0.33, cached: 0.17, output: 0.71 }, // Groq
  "text-embedding-3-small": { input: 0.02, cached: 0.02, output: 0 },
};

export type Usage = { input: number; cached: number; cacheWrite: number; output: number; reasoning: number };

/** Null for a model with no price here: an unknown cost must show as unknown, never as free. */
export function costUsd(model: string, u: Usage): number | null {
  const p = PRICES[model];
  if (!p) return null;
  const plain = Math.max(0, u.input - u.cached - u.cacheWrite); // cached and written tokens are part of the input count
  return (plain * p.input + u.cached * p.cached + u.cacheWrite * (p.cacheWrite ?? p.input) + u.output * p.output) / 1e6;
}
