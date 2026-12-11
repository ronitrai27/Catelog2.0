import pg from "pg";

/**
 * Search index in the same Postgres the chef checkpoints into: pgvector for meaning, pg_trgm for typos and
 * partial names, tsvector for words. Convex stays the source of truth: the index only decides WHICH agents
 * match, and every result is re-read from Convex before anyone sees it (see agent-search.ts).
 */
const g = globalThis as unknown as { __searchPool?: pg.Pool; __searchReady?: Promise<void>; __searchBreaker?: Breaker };

// ─── connection errors + circuit breaker ───

/** Error codes that mean the database could not be reached or answered too late (network, paused/killed connection, timeout). */
const CONNECTION_CODES = new Set([
  "ETIMEDOUT", "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "EAI_AGAIN", "EPIPE", "EDBDOWN",
  "57P01", // admin_shutdown (Neon restarting the compute)
  "57P03", // cannot_connect_now
  "57014", // statement_timeout
]);

/** True when the database could not be reached or did not answer in time, as opposed to a bug in a query. */
export function isConnectionError(e: unknown): boolean {
  const errs = e instanceof AggregateError ? [e, ...e.errors] : [e];
  return errs.some((x) => {
    const code = (x as { code?: string } | null)?.code;
    if (code && CONNECTION_CODES.has(code)) return true;
    const msg = x instanceof Error ? x.message : String(x);
    return /timeout exceeded when trying to connect|connection terminated|connection error and is not queryable|server closed the connection|query read timeout|statement timeout|connect ETIMEDOUT|getaddrinfo|circuit open/i.test(msg);
  });
}

/** Thrown instead of waiting on a database that has just failed several times in a row. */
export class DbDownError extends Error {
  code = "EDBDOWN";
  constructor(secs: number) {
    super(`search database circuit open: skipping it for ${secs}s after repeated connection errors`);
  }
}

type Breaker = { fails: number; openUntil: number };
const BREAKER_AFTER = 3; // consecutive connection errors
const BREAKER_OPEN_MS = 30_000;
const breaker = (): Breaker => (g.__searchBreaker ??= { fails: 0, openUntil: 0 });

/** True while the breaker is open: callers should go straight to their fallback. */
export function searchDbDown(): boolean {
  return Date.now() < breaker().openUntil;
}

function breakerCheck() {
  const b = breaker();
  if (b.openUntil && Date.now() >= b.openUntil) {
    b.openUntil = 0;
    b.fails = BREAKER_AFTER - 1; // half open: one more failure opens it again at once
  }
  if (b.openUntil) throw new DbDownError(Math.ceil((b.openUntil - Date.now()) / 1000));
}
const breakerOk = () => {
  const b = breaker();
  b.fails = 0;
  b.openUntil = 0;
};
function breakerFail(e: unknown) {
  if (!isConnectionError(e) || e instanceof DbDownError) return;
  const b = breaker();
  if (++b.fails >= BREAKER_AFTER) {
    b.openUntil = Date.now() + BREAKER_OPEN_MS;
    b.fails = 0;
    console.error(`[search] database failed ${BREAKER_AFTER} times in a row, using the fallback for ${BREAKER_OPEN_MS / 1000}s:`, e instanceof Error ? e.message : e);
  }
}

/**
 * pool.query / pool.connect behind the breaker. A query that dies on a connection Neon already closed (idle
 * suspend) is retried once on a fresh connection before it counts as a failure; every statement here is idempotent.
 */
function guarded(pool: pg.Pool): pg.Pool {
  const query = pool.query.bind(pool) as unknown as (...a: unknown[]) => Promise<unknown>;
  const connect = pool.connect.bind(pool) as unknown as (...a: unknown[]) => Promise<unknown>;
  (pool as unknown as { query: unknown }).query = async (...args: unknown[]) => {
    breakerCheck();
    try {
      const r = await query(...args);
      breakerOk();
      return r;
    } catch (e) {
      if (!isConnectionError(e)) throw e;
      // could not even connect (6s spent): trying again would only double the wait, go to the fallback now
      if (/timeout exceeded when trying to connect|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH/i.test(String((e as { code?: string; message?: string })?.code ?? "") + " " + String((e as Error)?.message ?? ""))) {
        breakerFail(e);
        throw e;
      }
      try {
        const r = await query(...args);
        breakerOk();
        return r;
      } catch (e2) {
        breakerFail(e2);
        throw e2;
      }
    }
  };
  (pool as unknown as { connect: unknown }).connect = (...args: unknown[]) => {
    // pg's own Pool.query calls this.connect(callback): the callback form must go straight through, or every query hangs
    if (typeof args[0] === "function") return (connect as (...a: unknown[]) => unknown)(...args);
    return (async () => {
      breakerCheck();
      try {
        const c = await connect();
        breakerOk();
        return c;
      } catch (e) {
        breakerFail(e);
        throw e;
      }
    })();
  };
  return pool;
}

export function searchPool(): pg.Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("SEARCH_NOT_CONFIGURED");
  if (!g.__searchPool) {
    // one pool per server process, kept across dev hot reloads
    // connectionTimeoutMillis: an unreachable database fails after 6s instead of hanging for a minute
    // query_timeout / statement_timeout: a slow statement is cancelled (client and server side) instead of holding a connection
    // keepAlive: Neon and NATs drop silent idle sockets; probes notice it before a query does
    const pool = new pg.Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 6_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      query_timeout: 15_000,
      statement_timeout: 15_000,
    });
    // an idle connection that dies emits "error" on the pool; without a listener Node treats it as an uncaught exception
    pool.on("error", (e) => console.error("[search] idle database connection error:", e.message));
    g.__searchPool = guarded(pool);
  }
  return g.__searchPool;
}

/** Word index: what the agent does (description, capabilities, tags) outweighs its name. */
const FTS_EXPR = `
  setweight(to_tsvector('english', description), 'B') ||
  setweight(to_tsvector('english', capabilities), 'B') ||
  setweight(to_tsvector('english', tag_text), 'B') ||
  setweight(to_tsvector('english', name), 'C')`;

/** text-embedding-3-small */
export const EMBED_DIMS = 1536;

/**
 * One cheap read: is everything the search needs already there (both extensions, the four columns the queries use,
 * the five indexes)? Then the ~12 DDL statements below are skipped. Any doubt (a missing piece, an odd schema)
 * returns false and the full idempotent DDL runs exactly as before, so this can only save work, never hide a gap.
 */
async function schemaIsReady(db: pg.Pool): Promise<boolean> {
  const { rows } = await db.query(`
    select
      (select count(*)::int from pg_extension where extname in ('vector', 'pg_trgm')) as ext,
      (select count(*)::int from information_schema.columns
        where table_schema = current_schema() and table_name = 'agent_search'
          and column_name in ('capabilities', 'task_embedding', 'fts', 'embedding')) as cols,
      (select count(*)::int from pg_indexes
        where schemaname = current_schema() and tablename = 'agent_search'
          and indexname in ('agent_search_task_vec', 'agent_search_fts', 'agent_search_name_trgm', 'agent_search_tags', 'agent_search_vec')) as idx`);
  const r = rows[0] as { ext: number; cols: number; idx: number } | undefined;
  return !!r && r.ext === 2 && r.cols === 4 && r.idx === 5;
}

/**
 * Makes sure the extensions, table and indexes exist, once per process. A schema that is already complete costs one
 * query; only a missing piece runs the (idempotent) DDL. `chef:migrate` passes `force` to always run it.
 */
export function ensureSearchSchema(opts: { force?: boolean } = {}): Promise<void> {
  g.__searchReady ??= (async () => {
    const db = searchPool();
    if (!opts.force && (await schemaIsReady(db))) return;
    await db.query("create extension if not exists vector");
    await db.query("create extension if not exists pg_trgm");
    await db.query(`
      create table if not exists agent_search (
        agent_id     text primary key,
        slug         text not null,
        name         text not null,
        name_norm    text not null,
        description  text not null,
        tag_text     text not null default '',
        capabilities text not null default '',
        tags         text[] not null default '{}',
        content_hash text not null,
        embedding    vector(${EMBED_DIMS}),
        fts          tsvector generated always as (${FTS_EXPR}) stored,
        updated_at   timestamptz not null default now()
      )`);
    // a table made before capabilities were indexed: add the column and rebuild the word index with it
    const has = await db.query(
      "select 1 from information_schema.columns where table_name = 'agent_search' and column_name = 'capabilities'",
    );
    if (has.rowCount === 0) {
      await db.query("drop index if exists agent_search_fts");
      await db.query("alter table agent_search drop column fts");
      await db.query("alter table agent_search add column capabilities text not null default ''");
      await db.query(`alter table agent_search add column fts tsvector generated always as (${FTS_EXPR}) stored`);
      await db.query("update agent_search set content_hash = ''"); // the next reconcile re-embeds with capabilities
    }
    // The chef's task search embeds description + capabilities + tag labels (no name) in its own column, so the
    // search bar's `embedding` stays exactly as it is. A table without it re-embeds every agent on the next reconcile.
    const hasTask = await db.query(
      "select 1 from information_schema.columns where table_name = 'agent_search' and column_name = 'task_embedding'",
    );
    if (hasTask.rowCount === 0) {
      await db.query(`alter table agent_search add column if not exists task_embedding vector(${EMBED_DIMS})`);
      await db.query("update agent_search set content_hash = ''");
    }
    await db.query("create index if not exists agent_search_task_vec on agent_search using hnsw (task_embedding vector_cosine_ops)");
    await db.query("create index if not exists agent_search_fts on agent_search using gin (fts)");
    await db.query("create index if not exists agent_search_name_trgm on agent_search using gin (name_norm gin_trgm_ops)");
    await db.query("create index if not exists agent_search_tags on agent_search using gin (tags)");
    await db.query("create index if not exists agent_search_vec on agent_search using hnsw (embedding vector_cosine_ops)");
  })().catch((e) => {
    g.__searchReady = undefined; // try again on the next request
    throw e;
  });
  return g.__searchReady;
}
