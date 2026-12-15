import { StateGraph, START, END, MemorySaver } from "@langchain/langgraph";
import { BaseCheckpointSaver } from "@langchain/langgraph";
import { isConnectionError } from "@/search/db";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import pg from "pg";
import { ChefGraphState } from "./state";
import { finalizeNode, guardNode } from "./guard/node";
import { instantNode } from "./instant/node";
import { CFG } from "./config";
import { getChefAgent } from "./heavy/agent";
import { hitlNode } from "./hitl/node";
import { temporaryMemoryAllowed, withRetries } from "./memory-fallback";

/** The graph itself, independent of where checkpoints live (tests pass an in-memory saver). */
export function buildChefGraph(checkpointer: BaseCheckpointSaver) {
  // guard and instant start together; finalize waits for both and keeps or drops the draft
  return (
    new StateGraph(ChefGraphState)
      .addNode("guard", guardNode)
      .addNode("instant", instantNode)
      .addNode("finalize", finalizeNode)
      // the tool-using agent: a createAgent (ReAct) subgraph with middleware; checkpointed every step
      .addNode("heavy", getChefAgent().graph)
      .addNode("hitl", hitlNode)
      .addEdge(START, "guard")
      .addEdge(START, "instant")
      .addEdge(["guard", "instant"], "finalize")
      // refused or chit-chat turns end here; tasks go on to the agent
      .addConditionalEdges("finalize", (s) => (s.blocked || s.modelKind === "instant" ? END : "heavy"), ["heavy", END])
      // a run proposal pauses in hitl (interrupt) until the human approves or denies
      .addConditionalEdges("heavy", (s) => (s.proposal ? "hitl" : END), ["hitl", END])
      .addEdge("hitl", END)
      .compile({ checkpointer })
  );
}

export type ChefGraph = ReturnType<typeof buildChefGraph>;
export type ChefGraphInfo = {
  graph: ChefGraph;
  checkpointer: "postgres" | "memory";
  /** Why memory was used, when it was. */
  fallbackReason?: string;
  compileMs: number;
  pool: pg.Pool | null;
};

/** How long Postgres gets to answer at boot. */
const PG_CONNECT_TIMEOUT_MS = CFG.pgConnectTimeoutMs;
const isProd = () => process.env.NODE_ENV === "production";
/** How often a call is tried before the user is told to try again (FALLBACK_TEMPORARY_MEMORY=false). Saving matters most. */
const READ_TRIES = 2;
const WRITE_TRIES = 3;

const withTimeout = <T>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${what} did not answer in ${ms}ms`)), ms))]);


/**
 * What happens when Postgres does not answer, chosen by FALLBACK_TEMPORARY_MEMORY (memory-fallback.ts).
 *
 * false: the call is tried again, then fails with MemoryBusyError, so a chat is never forgotten silently.
 *
 * true: a checkpointer that never blocks the chef: when Postgres cannot be reached (Neon waking up, a dropped socket, a
 * timeout) the call is served from an in-memory saver instead of failing the whole turn, and Postgres is retried
 * after 20s. While degraded, history written to memory is lost on restart; the answer still comes.
 */
class ResilientSaver extends BaseCheckpointSaver {
  private downUntil = 0;
  private readonly memory = new MemorySaver();
  constructor(private readonly primary: PostgresSaver) {
    super(primary.serde);
  }
  private async run<T>(what: string, onPrimary: () => Promise<T>, onMemory: () => Promise<T>): Promise<T> {
    // every checkpoint write is an upsert or "do nothing", so running one again is safe
    if (!temporaryMemoryAllowed()) return withRetries(onPrimary, what === "read" || what === "list" ? READ_TRIES : WRITE_TRIES, isConnectionError);
    if (Date.now() >= this.downUntil) {
      try {
        return await onPrimary();
      } catch (e) {
        if (!isConnectionError(e)) throw e;
        this.downUntil = Date.now() + CFG.pgRetryAfterMs;
        console.error(`[chef] checkpointer ${what}: Postgres unreachable, using memory for ${Math.round(CFG.pgRetryAfterMs / 1000)}s (${e instanceof Error ? e.message : e})`);
      }
    }
    return onMemory();
  }
  getTuple(config: Parameters<PostgresSaver["getTuple"]>[0]) {
    return this.run("read", () => this.primary.getTuple(config), () => this.memory.getTuple(config));
  }
  async *list(config: Parameters<PostgresSaver["list"]>[0], options?: Parameters<PostgresSaver["list"]>[1]) {
    // read the whole list first, so a failure halfway cannot leave the caller with half a history
    const items = await this.run(
      "list",
      async () => {
        const out = [];
        for await (const t of this.primary.list(config, options)) out.push(t);
        return out;
      },
      async () => {
        const out = [];
        for await (const t of this.memory.list(config, options)) out.push(t);
        return out;
      },
    );
    for (const t of items) yield t;
  }
  put(...a: Parameters<PostgresSaver["put"]>) {
    return this.run("write", () => this.primary.put(...a), () => this.memory.put(a[0], a[1], a[2]));
  }
  putWrites(...a: Parameters<PostgresSaver["putWrites"]>) {
    return this.run("write", () => this.primary.putWrites(...a), () => this.memory.putWrites(...a));
  }
  deleteThread(threadId: string) {
    return this.run("delete", () => this.primary.deleteThread(threadId), () => this.memory.deleteThread(threadId));
  }
}

type Saver = { saver: BaseCheckpointSaver; kind: "postgres" | "memory"; fallbackReason?: string; pool: pg.Pool | null };

/** Opens the checkpointer once per process (Postgres when reachable; memory in dev otherwise). */
async function openSaver(): Promise<Saver> {
  const url = process.env.DATABASE_URL;
  let fallbackReason = "DATABASE_URL is not set";
  if (url) {
    const pool = new pg.Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: PG_CONNECT_TIMEOUT_MS,
      keepAlive: true, // Neon and NATs drop silent idle sockets; probes notice it before a checkpoint write does
      keepAliveInitialDelayMillis: 10_000,
      query_timeout: CFG.pgQueryTimeoutMs, // a stuck statement is cancelled instead of holding a connection for ever
      statement_timeout: CFG.pgQueryTimeoutMs,
    });
    // an idle connection that dies emits "error" on the pool; without a listener Node treats it as an uncaught exception
    pool.on("error", (e) => console.error("[chef] checkpointer idle connection error:", e.message));
    try {
      await withTimeout(pool.query("select 1"), PG_CONNECT_TIMEOUT_MS, "Postgres");
      const saver = new PostgresSaver(pool);
      if (isProd()) {
        // production: tables are created at deploy time (pnpm chef:migrate), never on boot
        const { rows } = await pool.query<{ t: string | null }>("select to_regclass('public.checkpoints')::text as t");
        if (!rows[0]?.t) throw new Error("checkpoint tables are missing: run `pnpm chef:migrate` at deploy time");
      } else {
        await withTimeout(saver.setup(), PG_CONNECT_TIMEOUT_MS, "Postgres setup"); // dev convenience, idempotent
      }
      return { saver, kind: "postgres", pool };
    } catch (e) {
      pool.end().catch(() => {});
      fallbackReason = e instanceof Error ? e.message : String(e);
    }
  }
  if (!temporaryMemoryAllowed()) {
    throw new Error(`[chef] Postgres checkpointer unavailable (${fallbackReason}). Set FALLBACK_TEMPORARY_MEMORY=true to run without it.`);
  }
  console.warn(
    `\n[chef] ⚠ USING IN-MEMORY CHECKPOINTS: ${fallbackReason}.\n` +
      "[chef] ⚠ Paused approvals, rewind history and thread memory are lost on every restart. Set DATABASE_URL to fix.\n",
  );
  return { saver: new MemorySaver(), kind: "memory", fallbackReason, pool: null };
}

/**
 * One checkpointer and one graph per server process, kept on globalThis so the instrumentation warm-up and the route
 * handler (separate bundles) share them and hot reloads never open a second pool. In dev the graph is recompiled when
 * this module is reloaded (an edit to any chef file), on the same checkpointer, so history survives the edit.
 */
const g = globalThis as unknown as { __chefSaver?: Promise<Saver>; __chefGraph?: Promise<ChefGraphInfo>; __chefGraphModule?: object };
const MODULE = {};

function saver(): Promise<Saver> {
  g.__chefSaver ??= openSaver().catch((e) => {
    g.__chefSaver = undefined; // retry on the next request
    throw e;
  });
  return g.__chefSaver;
}

async function build(): Promise<ChefGraphInfo> {
  const s = await saver();
  const t = performance.now();
  // wrapped here, not when opened: the opened saver is cached across hot reloads and must stay the plain one
  const graph = buildChefGraph(s.kind === "postgres" ? new ResilientSaver(s.saver as PostgresSaver) : s.saver);
  return { graph, checkpointer: s.kind, fallbackReason: s.fallbackReason, compileMs: Math.round(performance.now() - t), pool: s.pool };
}

export function getChefGraphInfo(): Promise<ChefGraphInfo> {
  if (!isProd() && g.__chefGraphModule !== MODULE) {
    g.__chefGraph = undefined;
    g.__chefGraphModule = MODULE;
  }
  g.__chefGraph ??= build().catch((e) => {
    g.__chefGraph = undefined; // retry on the next request
    throw e;
  });
  return g.__chefGraph;
}

export async function getChefGraph(): Promise<ChefGraph> {
  return (await getChefGraphInfo()).graph;
}
