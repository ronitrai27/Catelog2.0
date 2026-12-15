/** The two safety settings, offline: chats per server and temporary memory. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCapacity } from "./capacity";
import { MemoryBusyError, temporaryMemoryAllowed, withRetries } from "./memory-fallback";

test("a full server refuses the next chat until one finishes", () => {
  const c = createCapacity(() => 2);
  const a = c.takeSlot();
  const b = c.takeSlot();
  assert.ok(a && b);
  assert.equal(c.takeSlot(), null);
  a();
  a(); // giving it back twice frees only one
  assert.equal(c.active(), 1);
  assert.ok(c.takeSlot());
  assert.equal(c.takeSlot(), null);
});

test("temporary memory: the setting wins, production defaults to off", () => {
  const on = (v: string | undefined, mode: string) => temporaryMemoryAllowed({ FALLBACK_TEMPORARY_MEMORY: v, NODE_ENV: mode });
  assert.equal(on("true", "production"), true);
  assert.equal(on("false", "development"), false);
  assert.equal(on(undefined, "production"), false);
  assert.equal(on("", "production"), false);
  assert.equal(on("maybe", "production"), false);
  assert.equal(on(undefined, "development"), true);
});

test("a busy database is tried again, then reported; other errors are not retried", async () => {
  const isConn = (e: unknown) => (e as Error).message === "conn";
  let n = 0;
  assert.equal(await withRetries(async () => (++n < 3 ? Promise.reject(new Error("conn")) : "saved"), 3, isConn, 1), "saved");
  await assert.rejects(withRetries(() => Promise.reject(new Error("conn")), 2, isConn, 1), MemoryBusyError);
  n = 0;
  await assert.rejects(withRetries(() => (n++, Promise.reject(new Error("bug"))), 3, isConn, 1), /bug/);
  assert.equal(n, 1);
});
