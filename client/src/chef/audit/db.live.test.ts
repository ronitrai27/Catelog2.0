/**
 * LIVE: the real Postgres in DATABASE_URL. Everything happens in a throwaway schema inside one transaction that is
 * rolled back, so nothing is left behind.   pnpm chef:test-audit
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { forgetThreads } from "../forget";
import { type Batch, ensureAuditSchema, insertBatch } from "./db";
import { Recorder } from "./recorder";

test("tables are created, rows are stored once, and nothing can change them", async () => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL is not set");
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("create schema chef_audit_test");
    await db.query("set local search_path to chef_audit_test");
    await ensureAuditSchema(db);

    const r = Object.assign(new Recorder(), { userId: "user-a", chatId: "chat-1", turnId: "turn-1" });
    r.event("request", { text: "quote ' \" \\ ; drop table chef_audit; -- ₹ 🍳 \u0000 \ud800" });
    r.call({ purpose: "agent", provider: "openai", model: "gpt-5.4-mini", latencyMs: 812.4, status: "ok", usage: { input: 3993, cached: 3840, cacheWrite: 0, output: 70, reasoning: 0 } });
    let batch!: Batch;
    await r.flush(async (b) => void (batch = b));
    await insertBatch(db, batch);
    await insertBatch(db, batch); // a retried write adds nothing

    const audit = await db.query("select * from chef_audit");
    const usage = await db.query("select * from chef_llm_usage");
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].user_id, "user-a");
    assert.match(audit.rows[0].data.text, /drop table/);
    assert.equal(usage.rows.length, 1);
    assert.equal(usage.rows[0].input_tokens, 3993);
    assert.ok(Number(usage.rows[0].cost_usd) > 0);

    for (const sql of ["update chef_audit set user_id = 'x'", "delete from chef_audit", "truncate chef_audit", "delete from chef_llm_usage", "update chef_llm_usage set cost_usd = 0"]) {
      await db.query("savepoint s");
      await assert.rejects(db.query(sql), /append-only/, sql);
      await db.query("rollback to savepoint s");
    }

    // Clear all: one user's threads go, another whose id starts the same way stays
    for (const t of ["checkpoints", "checkpoint_writes", "checkpoint_blobs"]) await db.query(`create table ${t} (thread_id text)`);
    for (const id of ["user-a:1", "user-a:1", "user-a:2", "user-ab:1"]) await db.query("insert into checkpoints values ($1)", [id]);
    assert.equal(await forgetThreads(db, "user-a"), 2);
    assert.deepEqual((await db.query("select thread_id from checkpoints")).rows, [{ thread_id: "user-ab:1" }]);
  } finally {
    await db.query("rollback").catch(() => {});
    await db.end();
  }
});
