import type pg from "pg";
import { auditPool, ensureSchema } from "../audit/db";
import { DEFAULT_DAILY_TOKENS } from "../budget";

/**
 * Everything the admin page reads. Every query has a time window and a row limit, so the page costs about the same
 * with a thousand rows or a hundred million (with the indexes in audit/db.ts).
 */
export const USERS_SHOWN = 20;
export const AUDIT_PAGE = 50;
const DAYS = 14;

const TOKENS = "coalesce(sum(coalesce(input_tokens,0) + coalesce(output_tokens,0)), 0)";
const MS = "(data->>'ms')::numeric";
const FIRST = "(data->>'firstTokenMs')::numeric";

async function db(): Promise<pg.Pool> {
  const pool = auditPool();
  if (!pool) throw new Error("DATABASE_URL is not set");
  await ensureSchema();
  return pool;
}

/** Postgres returns bigint and numeric as text. */
const nums = <T>(row: Record<string, unknown>, text: string[] = []): T =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === null || text.includes(k) || v instanceof Date ? v : Number(v)])) as T;

export type Today = { calls: number; tokens: number; input: number; cached: number; cost: number; users: number; estimated: number };
export type Latency = {
  turns: number; ok: number; failed: number; stopped: number; blocked: number;
  p50: number | null; p95: number | null; avg: number | null; first_p50: number | null; first_avg: number | null;
  warm_avg: number | null; cold_avg: number | null; cold_turns: number;
};
export type RouteLatency = { route: string; turns: number; p50: number; p95: number; avg: number };
export type ModelRow = { model: string; calls: number; input: number; cached: number; output: number; cost: number; avg_ms: number };
export type Day = { day: string; cost: number; tokens: number; turns: number };
export type UserRow = { user_id: string; email: string | null; tokens: number; cost: number; turns: number; today: number; budget: number | null; last_seen: string };
export type Storage = { name: string; rows: number; bytes: number };
export type Stats = {
  today: Today;
  latency: Latency;
  routes: RouteLatency[];
  models: ModelRow[];
  days: Day[];
  users: UserRow[];
  budget: { daily: number; enforce: boolean; blocked24h: number };
  storage: Storage[];
};

let cached: { at: number; value: Stats } | undefined;
export const clearStatsCache = () => void (cached = undefined);

export async function stats(): Promise<Stats> {
  if (cached && Date.now() - cached.at < 5_000) return cached.value;
  const p = await db();
  const q = <R extends pg.QueryResultRow = Record<string, unknown>>(sql: string, args: unknown[] = []) => p.query<R>(sql, args).then((r) => r.rows);

  const [today, latency, routes, models, days, users, budget, storage] = await Promise.all([
    q(`select count(*) as calls, ${TOKENS} as tokens, coalesce(sum(input_tokens),0) as input, coalesce(sum(cached_tokens),0) as cached,
         coalesce(sum(cost_usd),0) as cost, count(distinct user_id) as users, count(*) filter (where estimated) as estimated
       from chef_llm_usage where at > now() - interval '24 hours'`),
    q(`select count(*) as turns,
         count(*) filter (where data->>'status' = 'ok') as ok, count(*) filter (where data->>'status' = 'failed') as failed,
         count(*) filter (where data->>'status' = 'stopped') as stopped, count(*) filter (where data->>'status' = 'blocked') as blocked,
         percentile_cont(0.5) within group (order by ${MS}) as p50, percentile_cont(0.95) within group (order by ${MS}) as p95, avg(${MS}) as avg,
         percentile_cont(0.5) within group (order by ${FIRST}) as first_p50, avg(${FIRST}) as first_avg,
         avg(${MS}) filter (where coalesce(data->>'cold','false') = 'false') as warm_avg,
         avg(${MS}) filter (where data->>'cold' = 'true') as cold_avg, count(*) filter (where data->>'cold' = 'true') as cold_turns
       from chef_audit where kind = 'turn' and at > now() - interval '7 days'`),
    q(`select coalesce(data->>'route','other') as route, count(*) as turns, percentile_cont(0.5) within group (order by ${MS}) as p50,
         percentile_cont(0.95) within group (order by ${MS}) as p95, avg(${MS}) as avg
       from chef_audit where kind = 'turn' and at > now() - interval '7 days' group by 1 order by turns desc limit 5`),
    q(`select model, count(*) as calls, coalesce(sum(input_tokens),0) as input, coalesce(sum(cached_tokens),0) as cached,
         coalesce(sum(output_tokens),0) as output, coalesce(sum(cost_usd),0) as cost, avg(latency_ms) as avg_ms
       from chef_llm_usage where at > now() - interval '24 hours' group by model order by cost desc limit 10`),
    q(`with d as (select generate_series((now() at time zone 'utc')::date - ${DAYS - 1}, (now() at time zone 'utc')::date, '1 day')::date as day),
       u as (select (at at time zone 'utc')::date as day, sum(cost_usd) as cost, ${TOKENS} as tokens
             from chef_llm_usage where at > now() - interval '${DAYS} days' group by 1),
       t as (select (at at time zone 'utc')::date as day, count(*) as turns
             from chef_audit where kind = 'turn' and at > now() - interval '${DAYS} days' group by 1)
       select to_char(d.day, 'Mon DD') as day, coalesce(u.cost,0) as cost, coalesce(u.tokens,0) as tokens, coalesce(t.turns,0) as turns
       from d left join u using (day) left join t using (day) order by d.day`),
    q(`with top as (
         select user_id, ${TOKENS} as tokens, coalesce(sum(cost_usd),0) as cost, count(distinct turn_id) as turns,
           coalesce(sum(coalesce(input_tokens,0) + coalesce(output_tokens,0)) filter (where at > now() - interval '24 hours'), 0) as today,
           max(at) as last_seen
         from chef_llm_usage where at > now() - interval '7 days' group by user_id order by tokens desc limit ${USERS_SHOWN})
       select top.*, u.email, b.daily_tokens as budget from top
       left join chef_user u using (user_id) left join chef_budget b using (user_id) order by tokens desc`),
    q(`select (select daily_tokens from chef_budget where user_id = '*') as daily,
         (select enforce from chef_budget where user_id = '*') as enforce,
         (select count(*) from chef_audit where kind = 'budget_blocked' and at > now() - interval '24 hours') as blocked`),
    // counts stop at 100,000 so this stays cheap on a big table
    q(`select 'chef_audit' as name, (select count(*) from (select 1 from chef_audit limit 100000) x) as rows, pg_total_relation_size('chef_audit') as bytes
       union all
       select 'chef_llm_usage', (select count(*) from (select 1 from chef_llm_usage limit 100000) y), pg_total_relation_size('chef_llm_usage')`),
  ]);

  const value: Stats = {
    today: nums<Today>(today[0]),
    latency: nums<Latency>(latency[0]),
    routes: routes.map((r) => nums<RouteLatency>(r, ["route"])),
    models: models.map((r) => nums<ModelRow>(r, ["model"])),
    days: days.map((r) => nums<Day>(r, ["day"])),
    users: users.map((r) => nums<UserRow>(r, ["user_id", "email", "last_seen"])),
    budget: {
      daily: Number(budget[0].daily ?? DEFAULT_DAILY_TOKENS),
      enforce: (budget[0].enforce as boolean | null) ?? true,
      blocked24h: Number(budget[0].blocked),
    },
    storage: storage.map((r) => nums<Storage>(r, ["name"])),
  };
  cached = { at: Date.now(), value };
  return value;
}

export type AuditItem = { id: string; at: string; user_id: string; email: string | null; chat_id: string | null; kind: string; data: Record<string, unknown> };
export type AuditPage = { rows: AuditItem[]; next: string | null };

/** One page of the log, newest first. `before` is the cursor from the last page: no OFFSET, so old pages stay fast. */
export async function auditPage({ before, kind, user }: { before?: string; kind?: string; user?: string }): Promise<AuditPage> {
  const p = await db();
  const where: string[] = [];
  const args: unknown[] = [];
  const [at, id] = (before ?? "").split("|");
  if (at && id) {
    args.push(at, id);
    where.push(`(a.at, a.id) < ($${args.length - 1}::timestamptz, $${args.length}::uuid)`);
  }
  if (kind) where.push(`a.kind = $${args.push(kind)}`);
  if (user) where.push(`a.user_id = $${args.push(user)}`);
  const r = await p.query<AuditItem>(
    `select a.id, a.at, a.user_id, u.email, a.chat_id, a.kind, a.data from chef_audit a left join chef_user u using (user_id)
     ${where.length ? `where ${where.join(" and ")}` : ""} order by a.at desc, a.id desc limit ${AUDIT_PAGE + 1}`,
    args,
  );
  const rows = r.rows.slice(0, AUDIT_PAGE);
  const last = rows.at(-1);
  return { rows, next: r.rows.length > AUDIT_PAGE && last ? `${new Date(last.at).toISOString()}|${last.id}` : null };
}

/** `dailyTokens: null` removes a user's own budget (the default applies again). "*" is the default for everyone. */
export async function saveBudget(userId: string, dailyTokens: number | null, enforce: boolean | undefined, by: string): Promise<void> {
  const p = await db();
  if (dailyTokens === null) {
    if (userId !== "*") await p.query("delete from chef_budget where user_id = $1", [userId]);
    return;
  }
  await p.query(
    `insert into chef_budget (user_id, daily_tokens, enforce, updated_by) values ($1, $2, coalesce($3, true), $4)
     on conflict (user_id) do update set daily_tokens = excluded.daily_tokens, enforce = coalesce($3, chef_budget.enforce),
       updated_by = excluded.updated_by, updated_at = now()`,
    [userId, dailyTokens, enforce ?? null, by],
  );
}
