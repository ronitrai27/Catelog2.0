import type pg from "pg";

/** Deletes every checkpoint of one user's threads (thread ids are `<userId>:<chatId>`). Returns how many threads. */
export async function forgetThreads(db: pg.Pool | pg.Client, userId: string): Promise<number> {
  if (!userId) return 0;
  const prefix = `${userId}:`; // the colon stops one user id matching a longer one
  const found = await db.query<{ n: number }>("select count(distinct thread_id)::int as n from checkpoints where starts_with(thread_id, $1)", [prefix]);
  for (const table of ["checkpoint_writes", "checkpoint_blobs", "checkpoints"]) {
    await db.query(`delete from ${table} where starts_with(thread_id, $1)`, [prefix]);
  }
  return found.rows[0]?.n ?? 0;
}
