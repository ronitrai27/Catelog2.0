import { test } from "node:test";
import assert from "node:assert/strict";
import { announcePipelineEnd } from "./chatRuns";

type Row = Record<string, any>;
function fakeCtx(chat?: Row) {
  const messages: Row[] = [];
  const chats: Row[] = chat ? [chat] : [];
  const ctx: any = {
    db: {
      query: (table: string) => ({
        withIndex: (_n: string, f: (q: any) => any) => {
          const want: Row = {};
          f({ eq: function (k: string, v: unknown) { want[k] = v; return this; } });
          const rows = (table === "chat_messages" ? messages : chats).filter((r) => Object.entries(want).every(([k, v]) => r[k] === v));
          return { first: async () => rows[0] ?? null };
        },
      }),
      insert: async (_t: string, row: Row) => { messages.push(row); return "m1"; },
      patch: async (_id: string, p: Row) => { Object.assign(chats[0], p); },
    },
  };
  return { ctx, messages, chats };
}
const steps = (st: string[]) => st.map((status, i) => ({ stepId: `s${i + 1}`, agentSlug: `a${i}`, agentName: `Agent${i + 1}`, status, error: status === "failed" ? "boom" : undefined }));
const P = (chatId: string | undefined, st: string[]) => ({ _id: "pr1" as any, userId: "u1", name: "Outbound", chatId, steps: steps(st) });

test("no chat id: nothing is posted", async () => {
  const { ctx, messages } = fakeCtx();
  await announcePipelineEnd(ctx, P(undefined, ["succeeded"]), "succeeded", { charged: 3 });
  assert.equal(messages.length, 0);
});

test("success posts one run_done note with the charge, and a repeat is a no-op", async () => {
  const { ctx, messages, chats } = fakeCtx({ chatId: "c1", lastMessageAt: 1 });
  await announcePipelineEnd(ctx, P("c1", ["succeeded", "succeeded"]), "succeeded", { charged: 4.5 });
  await announcePipelineEnd(ctx, P("c1", ["succeeded", "succeeded"]), "succeeded", { charged: 4.5 });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].kind, "run_done");
  assert.equal(messages[0].messageId, "pipe-end-pr1");
  assert.equal(messages[0].userId, "u1");
  assert.equal(messages[0].runId, undefined);
  assert.match(messages[0].text, /all 2 steps finished/);
  assert.match(messages[0].text, /4\.5 credits/);
  assert.ok(chats[0].lastMessageAt > 1);
});

test("failure and cancel say how far it got", async () => {
  const a = fakeCtx();
  await announcePipelineEnd(a.ctx, P("c1", ["succeeded", "failed", "skipped"]), "failed", { charged: 2 });
  assert.match(a.messages[0].text, /after 1 of 3 steps \(Agent2 failed: boom\)/);
  const b = fakeCtx();
  await announcePipelineEnd(b.ctx, P("c1", ["succeeded", "skipped"]), "cancelled", { charged: 1 });
  assert.match(b.messages[0].text, /stopped after 1 of 2 steps/);
});
