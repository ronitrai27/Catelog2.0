import type pg from "pg";

/**
 * Daily cleanup of Chef's memory in Postgres. LangGraph saves a checkpoint at every step and never deletes one, but
 * a chat only needs its newest: that one holds the whole conversation. For chats idle longer than `idleDays` this
 * removes the older steps and the data only they used. The conversation, its summary and an open approval stay.
 *
 * What is lost is only the ability to go back to an exact earlier step; rewinding such a chat still works (rewind.ts).
 * The audit and token tables are not touched: they are append-only on purpose and hold costs and budgets.
 *
 * Safe beside live traffic: only checkpoints OLDER than the newest are deleted (ids are time-ordered), and a blob
 * goes only when no remaining checkpoint points at it. Small transactions, and it continues where it stopped.
 */
const PAGE = 100;

export type CleanupResult = { chats: number; checkpoints: number; writes: number; blobs: number; finished: boolean };

export async function cleanCheckpoints(
  pool: pg.Pool,
  { idleDays = Number(process.env.CHEF_HISTORY_DAYS) || 1, maxMs = 240_000 }: { idleDays?: number; maxMs?: number } = {},
): Promise<CleanupResult> {
  const until = Date.now() + maxMs;
  const out: CleanupResult = { chats: 0, checkpoints: 0, writes: 0, blobs: 0, finished: false };
  let after = "";
  while (Date.now() < until) {
    const page = await pool.query<{ thread_id: string; newest: string | null; old: boolean; idle: boolean | null }>(
      `with page as (
         select thread_id, max(checkpoint_id) filter (where checkpoint_ns = '') as newest
         from checkpoints where thread_id > $1 group by thread_id order by thread_id limit ${PAGE})
       select p.*, exists (select 1 from checkpoints o where o.thread_id = p.thread_id and o.checkpoint_id < p.newest) as old,
         (c.checkpoint->>'ts')::timestamptz < now() - make_interval(secs => $2) as idle
       from page p left join checkpoints c on c.thread_id = p.thread_id and c.checkpoint_ns = '' and c.checkpoint_id = p.newest
       order by p.thread_id`,
      [after, idleDays * 86_400],
    );
    if (page.rows.length === 0) {
      out.finished = true;
      break;
    }
    after = page.rows[page.rows.length - 1].thread_id;
    const due = page.rows.filter((r) => r.newest && r.idle && r.old);
    if (due.length === 0) continue;

    const ids = due.map((r) => r.thread_id);
    const newest = due.map((r) => r.newest);
    const client = await pool.connect();
    try {
      await client.query("begin");
      const old = (table: string) =>
        client.query(
          `delete from ${table} t using unnest($1::text[], $2::text[]) as k(thread_id, newest)
           where t.thread_id = k.thread_id and t.checkpoint_id < k.newest`,
          [ids, newest],
        );
      const writes = await old("checkpoint_writes");
      const checkpoints = await old("checkpoints");
      const blobs = await client.query(
        `delete from checkpoint_blobs b where b.thread_id = any($1::text[]) and not exists (
           select 1 from checkpoints c where c.thread_id = b.thread_id and c.checkpoint_ns = b.checkpoint_ns
             and c.checkpoint->'channel_versions'->>b.channel = b.version)`,
        [ids],
      );
      await client.query("commit");
      out.chats += due.length;
      out.checkpoints += checkpoints.rowCount ?? 0;
      out.writes += writes.rowCount ?? 0;
      out.blobs += blobs.rowCount ?? 0;
    } catch (e) {
      await client.query("rollback").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  return out;
}
