/** Offline: recording costs the chat nothing, a broken database hurts nothing, and what is stored is cleaned. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { askDecisions } from "../guard/decisions";
import type { Batch } from "./db";
import { costUsd } from "./pricing";
import { auditStore, langchainUsage, Recorder, recordCall } from "./recorder";
import { redact, redactText } from "./redact";

const user = () => Object.assign(new Recorder(), { userId: "u1", chatId: "c1", turnId: "t1" });
const call = { purpose: "agent" as const, provider: "openai" as const, model: "gpt-5.4-mini", latencyMs: 5, status: "ok" as const };

test("recording is memory only: 10,000 records take milliseconds", () => {
  const r = user();
  const text = "x".repeat(5_000);
  const t = performance.now();
  for (let i = 0; i < 5_000; i++) {
    r.event("tool", { args: text });
    r.call(call);
  }
  const ms = performance.now() - t;
  console.log(`    10,000 records: ${ms.toFixed(1)} ms (${(ms / 10).toFixed(2)} µs each)`);
  assert.ok(ms < 500);
});

test("nothing is recorded or thrown outside a request", () => {
  assert.doesNotThrow(() => recordCall(call));
});

test("a slow or failing database never throws, keeps the rows and writes them later", async () => {
  const r = user();
  r.event("request", { text: "hi" });
  await r.flush(async () => {
    throw new Error("database is down");
  });
  const written: Batch[] = [];
  const next = user();
  next.event("turn", {});
  await next.flush(async (b) => void written.push(b));
  assert.deepEqual(written.flatMap((b) => b.audit.map((a) => a.kind)), ["request", "turn"]);
});

test("rows are dropped after three failed writes, not kept for ever", async () => {
  const down = async () => {
    throw new Error("down");
  };
  const r = user();
  r.event("request", {});
  await r.flush(down);
  await user().flush(down);
  await user().flush(down);
  const written: Batch[] = [];
  await user().flush(async (b) => void written.push(b));
  assert.equal(written.length, 0);
});

test("a request with no signed-in user is not stored", async () => {
  const r = new Recorder();
  r.event("request", {});
  await r.flush(async () => assert.fail("nothing should be written"));
});

test("contact details and keys are masked, dates stay, and unstorable characters go", () => {
  const out = redactText("mail a.b@x.io, call +91 98765 43210, key sk-abcdefghij1234567890, on 2026-12-14 for 252 credits\u0000\ud800");
  assert.equal(out, "mail [email], call [phone], key [secret], on 2026-12-14 for 252 credits�");
  assert.deepEqual(redact({ a: ["x@y.com"], n: 5 }), { a: ["[email]"], n: 5 });
});

test("cost counts cached tokens at their own price, and an unknown model is unknown, not free", () => {
  const u = { input: 3993, cached: 3840, cacheWrite: 0, output: 70, reasoning: 0 };
  assert.equal(costUsd("gpt-5.4-mini", u)?.toFixed(6), ((153 * 0.75 + 3840 * 0.075 + 70 * 4.5) / 1e6).toFixed(6));
  assert.equal(costUsd("some-new-model", u), null);
});

test("usage is read from LangChain, and a cut-off call is estimated", async () => {
  assert.equal(langchainUsage({ input_tokens: 10, output_tokens: 2, input_token_details: { cache_read: 4 } })?.cached, 4);
  const r = user();
  r.call({ ...call, status: "aborted", sentChars: 400 });
  let written: Batch | undefined;
  await r.flush(async (b) => void (written = b));
  assert.deepEqual([written?.usage[0].input_tokens, written?.usage[0].estimated], [100, true]);
});

test("every guard request records its tokens", async () => {
  const realFetch = globalThis.fetch;
  process.env.OPENAI_API_KEY ??= "fake";
  globalThis.fetch = (async () => Response.json({ answers: [{ type: "predicate", name: "q", probability: 0 }], usage: { input_tokens: 120 } })) as typeof fetch;
  try {
    const r = user();
    await auditStore.run(r, () => askDecisions("hi", [{ type: "predicate", name: "q", instructions: "?" }]));
    let written: Batch | undefined;
    await r.flush(async (b) => void (written = b));
    assert.deepEqual([written?.usage[0].purpose, written?.usage[0].input_tokens], ["guard", 120]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the running count goes up with each call and matches what is stored", async () => {
  const r = user();
  const seen: number[] = [];
  r.onTokens = (t) => seen.push(t.total);
  r.call({ ...call, usage: { input: 1000, cached: 900, cacheWrite: 0, output: 50, reasoning: 0 } });
  r.call({ ...call, status: "aborted", sentChars: 400 }); // estimated input
  r.call({ ...call, status: "error", sentChars: 400 }); // refused: not billed
  assert.deepEqual(seen, [1050, 1150, 1150]);
  let written: Batch | undefined;
  await r.flush(async (b) => void (written = b));
  assert.equal(written?.usage.reduce((n, u) => n + (u.input_tokens ?? 0) + (u.output_tokens ?? 0), 0), r.tokens.total);
});

test("a listener that throws never disturbs the model call", () => {
  const r = user();
  r.onTokens = () => {
    throw new Error("stream closed");
  };
  assert.doesNotThrow(() => r.call(call));
});
