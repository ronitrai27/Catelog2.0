/** The chat lock, offline: a fake Redis shared by two "servers" (two separate createTurns). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTurns, type TurnStore } from "./turns";

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function fakeRedis() {
  const keys = new Map<string, string>();
  const store: TurnStore = {
    acquire: async (k, t) => (await tick(1), keys.has(k) ? false : (keys.set(k, t), true)),
    renew: async (k, t) => keys.get(k) === t,
    release: async (k, t) => void (keys.get(k) === t && keys.delete(k)),
    held: async (k) => keys.has(k),
  };
  return { keys, store };
}

test("only one of many simultaneous requests gets the chat, across two servers", async () => {
  const { store, keys } = fakeRedis();
  const a = createTurns(() => store);
  const b = createTurns(() => store);
  const got = (await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).acquireTurn("u:c")))).filter(Boolean);
  assert.equal(got.length, 1);
  got[0]!.release();
  await tick();
  assert.equal(keys.size, 0);
  const next = await b.acquireTurn("u:c");
  assert.ok(next);
  next.release();
});

test("different chats never block each other", async () => {
  const { store } = fakeRedis();
  const a = createTurns(() => store);
  const got = await Promise.all(["1", "2", "3"].map((c) => a.acquireTurn(c)));
  assert.ok(got.every(Boolean));
  for (const l of got) l!.release();
});

test("a lease that expired and went to another turn is not released by the old one", async () => {
  const { store, keys } = fakeRedis();
  const old = await createTurns(() => store).acquireTurn("u:c");
  keys.clear(); // expired
  const other = await createTurns(() => store).acquireTurn("u:c");
  old!.release();
  await tick();
  assert.equal(keys.size, 1);
  other!.release();
});

test("ready waits for a turn on another server", async () => {
  const { store } = fakeRedis();
  const lease = await createTurns(() => store).acquireTurn("u:c");
  const elsewhere = createTurns(() => store);
  assert.equal(await elsewhere.waitUntilSaved("u:c", 50), false);
  setTimeout(() => lease!.release(), 30);
  assert.equal(await elsewhere.waitUntilSaved("u:c", 3000), true);
});

test("Redis failing or missing: the chat still works and is locked on this server", async () => {
  const down = async () => { throw new Error("down"); };
  for (const store of [() => null, () => ({ acquire: down, renew: down, release: down, held: down }) as TurnStore]) {
    const t = createTurns(store);
    const lease = await t.acquireTurn("u:c");
    assert.ok(lease);
    assert.equal(await t.acquireTurn("u:c"), null);
    lease.release();
    await tick();
    const again = await t.acquireTurn("u:c");
    assert.ok(again);
    again.release();
  }
});

test("per-request storage is one object for every bundle of the server", async () => {
  const { chefRequest, toolSignal } = await import("./tools/context");
  const { auditStore } = await import("./audit/recorder");
  const shared = (globalThis as unknown as { __chefStorage: Record<string, unknown> }).__chefStorage;
  assert.deepEqual([shared.request, shared.toolSignal, shared.audit].map(Boolean), [true, true, true]);
  assert.ok(shared.request === chefRequest && shared.toolSignal === toolSignal && shared.audit === auditStore);
});
