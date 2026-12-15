/**
 * Every timeout and limit of the chef comes from the environment (see .env.example). The number in code is only the
 * fallback when the variable is missing or invalid, so a timeout can never silently become "wait for ever".
 */
const num = (name: string, fallback: number): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

const guardTimeoutMs = num("CHEF_GUARD_TIMEOUT_MS", 3000);

const EFFORTS = ["low", "medium", "high"] as const;
const effort = (name: string, fallback: (typeof EFFORTS)[number]) =>
  (EFFORTS as readonly string[]).includes(process.env[name] ?? "") ? (process.env[name] as (typeof EFFORTS)[number]) : fallback;

export const CFG = {
  /**
   * LangGraph steps one turn may take (its default is 25). A tool round is about 6 steps, so 25 was used up by three
   * tool calls, which building a pipeline needs. This must stay above 6 x the model call limit (8).
   */
  recursionLimit: num("CHEF_RECURSION_LIMIT", 100),
  /** Reasoning effort of the instant model. gpt-6-luna uses no reasoning at all on "low" (so no "Thinking" summary). */
  instantEffort: effort("CHEF_INSTANT_EFFORT", "medium"),
  /** Each guard classifier (Decisions) gets this long. */
  guardTimeoutMs,
  /** A failed Decisions call is tried once more with this long (same as the first try unless set). */
  /** Answers one server writes at the same time; the next message gets "Server is busy" (capacity.ts). */
  maxChats: Math.floor(num("CHEF_MAX_CHATS_PER_SERVER", 100)),
  /** The rate limiter's Redis may take this long; after that the request goes through. */
  rateLimitTimeoutMs: num("CHEF_RATELIMIT_TIMEOUT_MS", 1500),
  /** A new turn waits at most this long for a compaction still writing the thread. */
  compactWaitMs: num("CHEF_COMPACT_WAIT_MS", 4000),
  /** Compaction runs every N turns (minimum 2)... */
  compactEvery: Math.max(2, num("CHEF_COMPACT_EVERY", 10)),
  /** ...or sooner, once the saved history reaches this many messages or characters (about 4 characters a token). */
  compactMessages: num("CHEF_COMPACT_MESSAGES", 30),
  compactChars: num("CHEF_COMPACT_CHARS", 48_000),
  /** The summarizer model gets this long. */
  summarizeTimeoutMs: num("CHEF_SUMMARIZE_TIMEOUT_MS", 45_000),
  /** One tool attempt may take this long. */
  toolTimeoutMs: num("CHEF_TOOL_TIMEOUT_MS", 10_000),
  /** Tool retries after a timeout or temporary error. */
  toolRetries: num("CHEF_TOOL_RETRIES", 1),
  /** How long GET /ready holds the request while the last turn is still saving (the browser then asks again). */
  readyWaitMs: num("CHEF_READY_WAIT_MS", 25_000),
  /** Postgres (checkpointer) connect check, query and statement limits. */
  pgConnectTimeoutMs: num("CHEF_PG_CONNECT_TIMEOUT_MS", 6000),
  pgQueryTimeoutMs: num("CHEF_PG_QUERY_TIMEOUT_MS", 20_000),
  /** After a Postgres connection failure the chef uses memory for this long before trying again. */
  pgRetryAfterMs: num("CHEF_PG_RETRY_AFTER_MS", 20_000),
  /** Startup connection checks. */
  bootCheckTimeoutMs: num("CHEF_BOOT_CHECK_TIMEOUT_MS", 8000),
} as const;
