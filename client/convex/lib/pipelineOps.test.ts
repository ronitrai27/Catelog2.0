import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOpsCore, runPayloadCore, setInputsCore, summaryCore, type AgentLite, type PipelineDb, type StoredPipeline } from "./pipelineOps";
import { stepPrice } from "./pipelinePrice";

const S = (properties: object, required: string[] = []) => JSON.stringify({ type: "object", properties, required });
const str = (description?: string) => ({ type: "string", ...(description ? { description } : {}) });

const mk = (slug: string, name: string, input: string, output: string, extra: Partial<AgentLite> = {}): AgentLite => ({
  id: `id-${slug}`, slug, name, status: "active", inputSchemaJson: input, outputSchemaJson: output, holdCredits: 2, ...extra,
});

const AGENTS: AgentLite[] = [
  mk("leads", "LeadScout", S({ industry: str(), count: { type: "number", default: 10 } }, ["industry"]), S({ leads: { type: "array", items: { type: "object", properties: { company_name: str(), website_url: str() } } }, report: str("Lead report in Markdown") }, ["report"])),
  mk("outreach", "Outreach", S({ lead_name: str(), company_name: str(), product_role: str(), tone: { type: "string", enum: ["warm", "direct"], default: "warm" } }, ["lead_name", "product_role"]), S({ subject: str(), body: str() }, ["subject", "body"])),
  mk("research", "Research", S({ prompt: str() }, ["prompt"]), S({ answer: str() }, ["answer"])),
  mk("paused", "Paused", S({ prompt: str() }, ["prompt"]), S({ answer: str() }), { status: "paused" }),
  mk("selfhost", "SelfHosted", S({ prompt: str() }, ["prompt"]), S({ answer: str() }), { selfHosted: true }),
];

function memDb() {
  const rows = new Map<string, StoredPipeline>();
  let n = 0;
  const db: PipelineDb = {
    async getPipeline(id) { const r = rows.get(id); return r ? structuredClone(r) : null; },
    async agentsBySlug(slugs) { return new Map(AGENTS.filter((a) => slugs.includes(a.slug)).map((a) => [a.slug, a])); },
    async insertPipeline(p) { const id = `p${++n}`; rows.set(id, { id, ...structuredClone(p) }); return id; },
    async patchPipeline(id, p) { Object.assign(rows.get(id)!, structuredClone(p)); },
  };
  return { db, rows };
}
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => { assert.equal(r.ok, true, JSON.stringify(r)); return r as Extract<T, { ok: true }>; };

test("add creates a pipeline, ids are s1, s2", async () => {
  const { db, rows } = memDb();
  const r = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] }));
  assert.equal(r.created, true);
  assert.deepEqual(r.pipeline.steps.map((s) => s.stepId), ["s1", "s2"]);
  assert.equal(rows.get(r.pipeline.id)!.steps.length, 2);
});

test("auto-connect: leads output feeds outreach, user still owes industry and lead_name", async () => {
  const { db } = memDb();
  const r = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] }));
  const [a, b] = r.pipeline.steps;
  assert.deepEqual(a.missing, ["industry"]);
  assert.equal(a.connected, false);
  assert.equal(b.connected, true);
  assert.ok(b.fields.find((f) => f.key === "company_name")?.from?.kind === "step");
  // the lead report never becomes "product_role": only the user knows that
  assert.deepEqual(b.missing, ["lead_name", "product_role"]);
  assert.equal(r.pipeline.ready, false);
});

test("remove drops the step and its downstream wiring is rebuilt", async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] })).pipeline;
  const r = ok(await applyOpsCore(db, "u1", { pipelineId: p.id, ops: [{ op: "remove", stepId: "s1" }] }));
  assert.equal(r.pipeline.steps.length, 1);
  assert.equal(r.pipeline.steps[0].connected, false);
  assert.ok(r.pipeline.steps[0].fields.every((f) => f.from?.kind !== "step"));
});

test("move reorders and a step can no longer read from one after it", async () => {
  const { db, rows } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] })).pipeline;
  const r = ok(await applyOpsCore(db, "u1", { pipelineId: p.id, ops: [{ op: "move", stepId: "s2", to: 0 }] }));
  assert.deepEqual(r.pipeline.steps.map((s) => s.slug), ["outreach", "leads"]);
  assert.equal(r.pipeline.steps[0].connected, false);
  const order = rows.get(p.id)!.steps.map((x) => x.stepId);
  rows.get(p.id)!.steps.forEach((st, i) => {
    for (const m of JSON.parse(st.mappingsJson) as Array<{ source: string | null }>) {
      if (m.source) assert.ok(order.indexOf(m.source.split(".")[0]) < i, "a step reads only from earlier steps");
    }
  });
});

test("add at an index inserts in the middle and rewires", async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] })).pipeline;
  const r = ok(await applyOpsCore(db, "u1", { pipelineId: p.id, ops: [{ op: "add", slug: "research", at: 1 }] }));
  assert.deepEqual(r.pipeline.steps.map((s) => s.slug), ["leads", "research", "outreach"]);
  assert.equal(r.pipeline.steps[1].connected, true);
});

test("replace keeps the step id and typed values with the same field name", async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "research" }] })).pipeline;
  ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { prompt: "AI SaaS" } }));
  const r = ok(await applyOpsCore(db, "u1", { pipelineId: p.id, ops: [{ op: "replace", stepId: "s1", slug: "leads" }] }));
  assert.equal(r.pipeline.steps[0].stepId, "s1");
  assert.equal(r.pipeline.steps[0].slug, "leads");
  assert.ok(!r.pipeline.steps[0].fields.some((f) => f.value === "AI SaaS"));
});

test("rename", async () => {
  const { db } = memDb();
  const r = ok(await applyOpsCore(db, "u1", { ops: [{ op: "rename", name: "  Outbound  " }, { op: "add", slug: "leads" }] }));
  assert.equal(r.pipeline.name, "Outbound");
});

test("all-or-nothing: a bad op saves nothing", async () => {
  const { db, rows } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }] })).pipeline;
  const bad = await applyOpsCore(db, "u1", { pipelineId: p.id, ops: [{ op: "add", slug: "outreach" }, { op: "remove", stepId: "nope" }] });
  assert.equal(bad.ok, false);
  assert.equal(rows.get(p.id)!.steps.length, 1);
  const none = await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "ghost" }] });
  assert.equal(none.ok, false);
  assert.equal(rows.size, 1);
});

test("paused, self-hosted and unknown agents are refused with a clear code", async () => {
  const { db } = memDb();
  for (const [slug, code] of [["paused", "AGENT_UNAVAILABLE"], ["selfhost", "AGENT_UNAVAILABLE"], ["ghost", "AGENT_NOT_FOUND"]] as const) {
    const r = await applyOpsCore(db, "u1", { ops: [{ op: "add", slug }] });
    assert.equal(r.ok === false && r.code, code);
  }
});

test("at most 10 steps", async () => {
  const { db } = memDb();
  const r = await applyOpsCore(db, "u1", { ops: Array.from({ length: 11 }, () => ({ op: "add" as const, slug: "research" })) });
  assert.equal(r.ok === false && r.code, "TOO_MANY_STEPS");
});

test("ownership: another user sees NOT_FOUND on every entry point and nothing changes", async () => {
  const { db, rows } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "research" }] })).pipeline;
  const before = JSON.stringify(rows.get(p.id));
  const a = await applyOpsCore(db, "u2", { pipelineId: p.id, ops: [{ op: "remove", stepId: "s1" }] });
  const b = await setInputsCore(db, "u2", { pipelineId: p.id, stepId: "s1", values: { prompt: "x" } });
  const c = await summaryCore(db, "u2", p.id);
  for (const r of [a, b, c]) assert.equal(r.ok === false && r.code, "NOT_FOUND");
  assert.equal(JSON.stringify(rows.get(p.id)), before);
  const gone = await summaryCore(db, "u1", "missing");
  assert.equal(gone.ok === false && gone.code, "NOT_FOUND");
});

test("setInputs: stores strings, returns typed values and what is still missing", async () => {
  const { db, rows } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] })).pipeline;
  const r = ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { industry: "SaaS", count: 50 } }));
  assert.equal(r.typed.industry, "SaaS");
  assert.equal(r.typed.count, 50);
  assert.deepEqual(r.step.missing, []);
  assert.equal(JSON.parse(rows.get(p.id)!.steps[0].manualJson).count, "50");
  assert.equal(r.pipeline.ready, false);
  const r2 = ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s2", values: { lead_name: "Priya", product_role: "Founder" } }));
  assert.deepEqual(r2.step.missing, []);
  assert.equal(r2.pipeline.ready, true);
});

test("setInputs: merges, and an empty value clears", async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }] })).pipeline;
  ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { industry: "SaaS" } }));
  const r = ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { count: "20" } }));
  assert.equal(r.step.fields.find((f) => f.key === "industry")?.value, "SaaS");
  const c = ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { industry: "" } }));
  assert.deepEqual(c.step.missing, ["industry"]);
});

test("setInputs: rejects unknown fields, wrong types and bad choices, saving nothing", async () => {
  const { db, rows } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] })).pipeline;
  const before = JSON.stringify(rows.get(p.id));
  const a = await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { industry: "x", nope: "y" } });
  const b = await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { count: "lots" } });
  const c = await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s2", values: { tone: "rude" } });
  const d = await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "zz", values: { a: "b" } });
  assert.equal(a.ok === false && a.code, "INVALID_VALUE");
  assert.equal(b.ok === false && b.code, "INVALID_VALUE");
  assert.equal(c.ok === false && c.code, "INVALID_VALUE");
  assert.equal(d.ok === false && d.code, "STEP_NOT_FOUND");
  assert.equal(JSON.stringify(rows.get(p.id)), before);
});

test("summary: structured view, price total and readable text", async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] })).pipeline;
  const s = ok(await summaryCore(db, "u1", p.id)).pipeline;
  assert.equal(s.maxCredits, 4);
  assert.match(s.text, /LeadScout/);
  assert.match(s.text, /still needs: industry/);
  assert.match(s.text, /Not ready/);
});

test("summary warns about an unreachable step and an unavailable agent", async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "research" }, { op: "add", slug: "leads" }] })).pipeline;
  assert.ok(p.warnings.some((w) => /takes nothing from the steps before/.test(w)) || p.steps[1].connected);
  AGENTS.find((a) => a.slug === "research")!.status = "paused";
  const s = ok(await summaryCore(db, "u1", p.id)).pipeline;
  AGENTS.find((a) => a.slug === "research")!.status = "active";
  assert.equal(s.steps[0].available, false);
  assert.equal(s.ready, false);
});

test("runPayload: refuses until ready, then sends typed values with defaults", async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] })).pipeline;
  const early = await runPayloadCore(db, "u1", p.id);
  assert.equal(early.ok, false);
  assert.equal((early as { code: string }).code, "NOT_READY");
  assert.match((early as { message: string }).message, /LeadScout needs industry/);
  ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { industry: "SaaS", count: 50 } }));
  ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s2", values: { lead_name: "Ana", product_role: "Founder" } }));
  const r = ok(await runPayloadCore(db, "u1", p.id));
  assert.deepEqual(r.steps.map((s) => s.slug), ["leads", "outreach"]);
  assert.deepEqual(JSON.parse(r.steps[0].manualJson), { industry: "SaaS", count: 50 });
  assert.equal(JSON.parse(r.steps[1].manualJson).tone, "warm", "an unmapped field left empty gets its default");
  assert.equal((await runPayloadCore(db, "u2", p.id)).ok, false, "someone else's pipeline is NOT_FOUND");
});

const perLead = { shape: "per_unit" as const, unitLabel: "lead", countKey: "count", outputKey: "leads", pricePerUnitMicros: 900_000, minChargeMicros: 1_000_000, maxUnitsPerRun: 20 };
const withPerLead = async (f: () => Promise<void>) => {
  const a = AGENTS.find((x) => x.slug === "leads")!;
  a.unitPlan = perLead;
  try { await f(); } finally { delete a.unitPlan; }
};

test("per-unit step: priced for the typed count, else the default, and the plan's limit is enforced", () => withPerLead(async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "research" }] })).pipeline;
  const max = async () => ok(await summaryCore(db, "u1", p.id)).pipeline.maxCredits;
  assert.equal(await max(), 1010); // default 10 leads + 2
  const r = ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { industry: "AI", count: 5 } }));
  assert.equal(r.step.holdCredits, 504);
  assert.equal(await max(), 506);
  const over = await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { count: 21 } });
  assert.equal(over.ok === false && over.code, "INVALID_VALUE");
  assert.equal(await max(), 506);
}));

test("per-unit step: a count that comes from an earlier step is priced at the maximum", () => {
  const schema = AGENTS[0].inputSchemaJson;
  const mapped = [{ input: "count", source: "s1.total", transform: "none" as const, score: 1, kind: "direct" as const }];
  assert.equal(stepPrice(perLead, mapped, {}, schema).credits, 2016);
  assert.equal(stepPrice(perLead, mapped, { count: "3" }, schema).credits, 302.4); // typed wins at run time too
  assert.ok(stepPrice(perLead, [], { count: "21" }, schema).problem);
});

test("summary text lists optional fields until they are set", async () => {
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "leads" }, { op: "add", slug: "outreach" }] })).pipeline;
  assert.match(p.text, /optional, not set: count \(number, default 10\)/);
  assert.match(p.text, /tone \(one of warm\/direct, default warm\)/);
  const r = ok(await setInputsCore(db, "u1", { pipelineId: p.id, stepId: "s1", values: { industry: "AI", count: 5 } }));
  assert.match(r.pipeline.text, /count=5/);
  assert.doesNotMatch(r.pipeline.text, /count \(number/);
});

test("summary text: many fields keep every name but stay small", async () => {
  const props = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`field_${i}`, str("A long description of this field ".repeat(10))]));
  AGENTS.push(mk("big", "Big", S(props), S({ answer: str() })));
  const { db } = memDb();
  const p = ok(await applyOpsCore(db, "u1", { ops: [{ op: "add", slug: "big" }] })).pipeline;
  AGENTS.pop();
  for (let i = 0; i < 50; i++) assert.ok(p.text.includes(`field_${i} `), `field_${i}`);
  assert.ok(p.text.length < 1500, String(p.text.length));
});
