import pg from "pg";

/**
 * The audit and token tables in Postgres. Both are append-only (a trigger refuses UPDATE, DELETE and TRUNCATE), so
 * nothing the app or a user does can change a row. Flat rows with their own id and time: easy to copy to ClickHouse
 * later. Its own small pool, so writing never takes a connection the chat needs.
 */
export type AuditRow = { id: string; at: string; user_id: string; chat_id: string | null; turn_id: string | null; kind: string; data: unknown };
export type UsageRow = {
  id: string;
  at: string;
  user_id: string;
  chat_id: string | null;
  turn_id: string | null;
  purpose: string;
  provider: string;
  model: string;
  input_tokens: number | null;
  cached_tokens: number | null;
  cache_write_tokens: number | null;
  output_tokens: number | null;
  reasoning_tokens: number | null;
  cost_usd: number | null;
  latency_ms: number;
  status: string;
  estimated: boolean;
  error: string | null;
};
export type Batch = { audit: AuditRow[]; usage: UsageRow[]; users?: { user_id: string; email: string }[] };

const WHO = "id uuid primary key, at timestamptz not null, user_id text not null, chat_id text, turn_id text";

export const AUDIT_DDL = `
create table if not exists chef_audit (${WHO}, kind text not null, data jsonb not null default '{}');
create index if not exists chef_audit_user_at on chef_audit (user_id, at desc);
create index if not exists chef_audit_chat_at on chef_audit (chat_id, at);
create index if not exists chef_audit_at on chef_audit (at desc);
create table if not exists chef_llm_usage (${WHO},
  purpose text not null, provider text not null, model text not null,
  input_tokens int, cached_tokens int, cache_write_tokens int, output_tokens int, reasoning_tokens int,
  cost_usd numeric(14,8), latency_ms int not null, status text not null, estimated boolean not null default false, error text);
create index if not exists chef_llm_usage_user_at on chef_llm_usage (user_id, at desc);
create index if not exists chef_llm_usage_at on chef_llm_usage (at desc);
create or replace function chef_append_only() returns trigger language plpgsql as
  $$ begin raise exception '% is append-only', tg_table_name; end $$;
create or replace trigger chef_audit_keep before update or delete on chef_audit for each row execute function chef_append_only();
create or replace trigger chef_audit_no_truncate before truncate on chef_audit for each statement execute function chef_append_only();
create or replace trigger chef_llm_usage_keep before update or delete on chef_llm_usage for each row execute function chef_append_only();
create or replace trigger chef_llm_usage_no_truncate before truncate on chef_llm_usage for each statement execute function chef_append_only();
create index if not exists chef_audit_turns on chef_audit (at desc) where kind = 'turn';
-- these two can change: who a user id belongs to (erasable), and the budgets the admin sets
create table if not exists chef_user (user_id text primary key, email text not null, seen_at timestamptz not null default now());
create table if not exists chef_budget (user_id text primary key, daily_tokens bigint not null check (daily_tokens >= 0),
  enforce boolean not null default true, updated_at timestamptz not null default now(), updated_by text);
`;

const g = globalThis as unknown as { __chefAuditPool?: pg.Pool; __chefAuditSchema?: Promise<void> };

export function auditPool(): pg.Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url || process.env.CHEF_AUDIT === "off") return null;
  if (!g.__chefAuditPool) {
    g.__chefAuditPool = new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 6_000, query_timeout: 8_000, idleTimeoutMillis: 30_000 });
    g.__chefAuditPool.on("error", (e) => console.error("[chef:audit] idle connection error:", e.message));
  }
  return g.__chefAuditPool;
}

/** Creates the tables once. The advisory lock stops two servers creating them at the same moment. */
export async function ensureAuditSchema(db: pg.Pool | pg.Client): Promise<void> {
  // the newest table: when it is missing the whole (repeatable) script runs, which also upgrades an older database
  const found = await db.query<{ t: string | null }>("select to_regclass('chef_budget')::text as t");
  if (found.rows[0]?.t) return;
  // one statement string runs as one transaction, so the lock is held until all of it is made
  await db.query(`select pg_advisory_xact_lock(hashtext('chef_audit_schema')); ${AUDIT_DDL}`);
}

async function insert(db: pg.Pool | pg.Client, table: string, rows: object[], columns: string): Promise<void> {
  if (rows.length === 0) return;
  // one statement for any number of rows; a retried row is skipped by its id
  const names = columns.split(",").map((c) => c.trim().split(" ")[0]).join(", ");
  await db.query(`insert into ${table} (${names}) select ${names} from jsonb_to_recordset($1::jsonb) as r(${columns}) on conflict (id) do nothing`, [
    JSON.stringify(rows),
  ]);
}

const WHO_TYPES = "id uuid, at timestamptz, user_id text, chat_id text, turn_id text";

export async function insertBatch(db: pg.Pool | pg.Client, batch: Batch): Promise<void> {
  await insert(db, "chef_audit", batch.audit, `${WHO_TYPES}, kind text, data jsonb`);
  await insert(
    db,
    "chef_llm_usage",
    batch.usage,
    `${WHO_TYPES}, purpose text, provider text, model text, input_tokens int, cached_tokens int, cache_write_tokens int, output_tokens int, reasoning_tokens int, cost_usd numeric, latency_ms int, status text, estimated boolean, error text`,
  );
}

/** Writes to the real database. Does nothing without DATABASE_URL (tests) or with CHEF_AUDIT=off. Throws on failure. */
export async function writeBatch(batch: Batch): Promise<void> {
  const db = auditPool();
  if (!db) return;
  await ensureSchema();
  await insertBatch(db, batch);
  for (const u of batch.users ?? []) {
    await db.query("insert into chef_user (user_id, email) values ($1, $2) on conflict (user_id) do update set email = excluded.email, seen_at = now()", [u.user_id, u.email]);
  }
}

/** Makes sure the tables exist, once per process. */
export function ensureSchema(): Promise<void> {
  const db = auditPool();
  if (!db) return Promise.resolve();
  g.__chefAuditSchema ??= ensureAuditSchema(db).catch((e) => {
    g.__chefAuditSchema = undefined; // try again next time
    throw e;
  });
  return g.__chefAuditSchema;
}
