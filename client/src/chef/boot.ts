import { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api";
import { getRedis } from "@/lib/redis/client";
import { getChefGraphInfo } from "./graph";
import { decisionsKey, warmDecisions } from "./guard/decisions";
import { CFG } from "./config";
import { loadSessionKeys } from "./session";

type Check = { name: string; status: "ok" | "warn" | "fail"; detail: string; ms?: number };

const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer in ${ms}ms`)), ms))]);

async function timed(name: string, fn: () => Promise<{ status?: Check["status"]; detail: string }>): Promise<Check> {
  const t = performance.now();
  try {
    const r = await fn();
    return { name, status: r.status ?? "ok", detail: r.detail, ms: Math.round(performance.now() - t) };
  } catch (e) {
    return { name, status: "fail", detail: e instanceof Error ? e.message : String(e), ms: Math.round(performance.now() - t) };
  }
}

const ICON = { ok: "✓", warn: "⚠", fail: "✗" } as const;

async function run(): Promise<void> {
  const started = performance.now();

  // 1. compile the graph once (opens and verifies the Postgres checkpointer pool)
  const graphCheck = await timed("graph", async () => {
    const info = await getChefGraphInfo();
    return {
      status: info.checkpointer === "postgres" ? "ok" : "warn",
      detail:
        `compiled (guard ∥ instant → finalize → agent[createAgent] → hitl) in ${info.compileMs}ms, ` +
        `checkpointer=${info.checkpointer}${info.fallbackReason ? ` (${info.fallbackReason})` : ""}`,
    };
  });

  // 2. everything else in parallel
  const others = await Promise.all([
    timed("session keys", async () => {
      // fetched now, so the first user's sign-in check does not wait for them
      await loadSessionKeys();
      return { detail: "public keys for checking sign-ins loaded" };
    }),
    timed("decisions warm-up", async () => {
      // opens the TLS connection now, so the first user's guard call does not pay the ~1.4s handshake
      if (!decisionsKey()) return { status: "warn", detail: "skipped: no OpenAI key" };
      await warmDecisions();
      return { detail: "connection to the Decisions API is open" };
    }),
    timed("postgres pool", async () => {
      const info = await getChefGraphInfo().catch(() => null);
      if (!info?.pool) return { status: "warn", detail: "no Postgres pool (memory checkpoints)" };
      await withTimeout(info.pool.query("select 1"), CFG.bootCheckTimeoutMs);
      return { detail: `checkpointer pool ok (${info.pool.totalCount} open)` };
    }),
    timed("search", async () => {
      if (!process.env.DATABASE_URL) return { status: "warn", detail: "skipped: DATABASE_URL is not set (agent search unavailable)" };
      const { skipPostgresSearch } = await import("@/search/flags");
      if (skipPostgresSearch()) return { detail: "skipped: MAKE_SKIP_POSTGRES_SEARCH is on, agent search runs on Convex only" };
      const { ensureSearchSchema, searchPool } = await import("@/search/db");
      await withTimeout(ensureSearchSchema(), CFG.bootCheckTimeoutMs);
      await withTimeout(Promise.all([1, 2, 3].map(() => searchPool().query("select 1"))), CFG.bootCheckTimeoutMs);
      return { detail: "search index ready, 3 connections warm" };
    }),
    timed("redis", async () => {
      const redis = getRedis();
      if (!redis) return { status: "warn", detail: "not configured: rate limit off, compaction lock is in-process" };
      await withTimeout(redis.ping(), CFG.bootCheckTimeoutMs);
      return { detail: "ping ok" };
    }),
    timed("convex", async () => {
      const url = process.env.NEXT_PUBLIC_CONVEX_URL;
      if (!url) return { status: "fail", detail: "NEXT_PUBLIC_CONVEX_URL is not set" };
      await withTimeout(new ConvexHttpClient(url).query(api.agents.listFeatured, {}), CFG.bootCheckTimeoutMs);
      return { detail: "reachable" };
    }),
    timed("keys", async () => {
      const missing = [
        ["OPENAI_API_KEY/OPENAPI_KEY", decisionsKey()],
        ["GROQ_API_KEY", process.env.GROQ_API_KEY],
        ["GPT_HEAVY_MODEL", process.env.GPT_HEAVY_MODEL],
        ["GPT_INSTANT_MODEL", process.env.GPT_INSTANT_MODEL],
      ]
        .filter(([, v]) => !v)
        .map(([k]) => k);
      return missing.length
        ? { status: "fail", detail: `missing ${missing.join(", ")}` }
        : {
            detail:
              `openai (decisions=${process.env.DECISIONS_MODEL ?? "gpt-6-luna"}, heavy=${process.env.GPT_HEAVY_MODEL}, instant=${process.env.GPT_INSTANT_MODEL}), ` +
              `groq (summarizer=${process.env.GROQ_MODEL ?? "openai/gpt-oss-120b"})`,
          };
    }),
  ]);

  const checks = [graphCheck, ...others];
  for (const c of checks) {
    const line = `[chef:boot] ${ICON[c.status]} ${c.name.padEnd(13)} ${c.detail}${c.ms !== undefined ? ` (${c.ms}ms)` : ""}`;
    if (c.status === "fail") console.error(line);
    else if (c.status === "warn") console.warn(line);
  }
  const ok = checks.filter((c) => c.status === "ok").length;
  const warn = checks.filter((c) => c.status === "warn").length;
  const fail = checks.filter((c) => c.status === "fail").length;
  const total = Math.round(performance.now() - started);
  const summary = `[chef:boot] ${graphCheck.status === "fail" ? "✗ graph NOT compiled" : "graph compiled"} · all connections checked: ${ok} ok, ${warn} warning, ${fail} failed · ${total}ms`;
  if (fail) console.error(summary);

  if (graphCheck.status === "fail" && process.env.NODE_ENV === "production") {
    // fail loudly: a chef without its checkpointer would silently drop approvals and memory
    console.error("[chef:boot] ✗ refusing to start without the chef graph in production.");
    process.exit(1);
  }
}

const g = globalThis as unknown as { __chefBoot?: Promise<void> };

/** Runs once per server process (safe to call from instrumentation and again from a route). */
export function bootChef(): Promise<void> {
  g.__chefBoot ??= run();
  return g.__chefBoot;
}
