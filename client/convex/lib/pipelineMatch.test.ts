import { test } from "node:test";
import assert from "node:assert/strict";
import { checkedLink, compat, feedsTypes, flattenSchema, resolveInput, type FlatField } from "./pipelineIO";
import { applyOpsCore, linkPlanCore, setLinksCore, type AgentLite, type PipelineDb, type StoredPipeline } from "./pipelineOps";

// Many pipeline shapes, not only lead -> outreach. Schemas follow the ones agents really register.
const obj = (properties: Record<string, unknown>, required: string[] = Object.keys(properties)) => ({ type: "object", properties, required });
const s = { type: "string" };
const n = { type: "integer" };
const list = (items: unknown) => ({ type: "array", items });
const lead = obj({ company: s, domain: s, contact_name: s, title: s, email: s }, []);

const A = {
  leadhound: { in: obj({ icp: s, lead_count: n }), out: obj({ leads: list(lead), total_found: n }, ["leads"]) },
  coldcraft: { in: obj({ leads: list(lead), offer: s, tone: s }, ["leads"]), out: obj({ emails: list(obj({ to: s, subject: s, body: s })), report: s }) },
  firmoscope: { in: obj({ leads: list(lead) }), out: obj({ leads: list(lead), enriched_count: n }) },
  research: { in: obj({ topic: s }), out: obj({ report: s, sources: list(s) }, ["report"]) },
  verify: { in: obj({ report: s, sources: list(s) }, ["report"]), out: obj({ report: s, claims: list(obj({ claim: s, verdict: s })), accuracy_score: { type: "number" } }, ["report"]) },
  brief: { in: obj({ report: s, max_words: n }, ["report"]), out: obj({ text: s, key_points: list(s) }) },
  posts: { in: obj({ text: s, platforms: list(s) }, ["text"]), out: obj({ posts: list(obj({ platform: s, content: s })) }) },
  translate: { in: obj({ text: s, target_language: s }, ["text"]), out: obj({ text: s, language: s }) },
  gtm: { in: obj({ product: s, businessModel: s, stage: s }), out: obj({ summary: s, report: s }) },
  notes: { in: obj({ transcript: s }), out: obj({ report: s, action_items: list(obj({ task: s, owner: s }, [])) }) },
  review: { in: obj({ repo_url: s }), out: obj({ report: s }) },
};
type Name = keyof typeof A;
const outs = (names: Name[]): FlatField[] => names.flatMap((a, i) => flattenSchema(A[a].out, "out").map((f) => ({ ...f, path: `s${i + 1}.${f.path}`, step: i })));
const wire = (before: Name[], target: Name) => compat(outs(before), flattenSchema(A[target].in, "in"));
const got = (c: ReturnType<typeof compat>) => Object.fromEntries(c.mappings.map((m) => [m.input, m.source]));

test("a list feeds the list of the same name", () => {
  assert.deepEqual(got(wire(["leadhound"], "coldcraft")), { leads: "s1.leads" });
  assert.deepEqual(got(wire(["leadhound"], "firmoscope")), { leads: "s1.leads" });
});

test("the newest version wins: enriched leads, verified report", () => {
  assert.equal(got(wire(["leadhound", "firmoscope"], "coldcraft")).leads, "s2.leads");
  assert.equal(got(wire(["research", "verify"], "brief")).report, "s2.report");
});

test("an email address never fills a free-text field", () => {
  assert.equal(flattenSchema(A.leadhound.out, "out").find((f) => f.path === "leads[].email")?.sem, "email");
  assert.equal(got(wire(["leadhound"], "coldcraft")).offer, undefined);
  assert.deepEqual(got(wire(["leadhound"], "research")), {});
  assert.deepEqual(got(wire(["leadhound"], "gtm")), {});
});

test("documents chain through research, check, shorten, post and translate", () => {
  assert.deepEqual(got(wire(["research"], "verify")), { report: "s1.report", sources: "s1.sources" });
  assert.equal(got(wire(["research"], "brief")).report, "s1.report");
  assert.equal(got(wire(["research"], "posts")).text, "s1.report");
  assert.equal(got(wire(["brief"], "translate")).text, "s1.text");
  assert.equal(got(wire(["notes"], "brief")).report, "s1.report");
  assert.equal(got(wire(["research"], "research")).topic, "s1.report");
});

test("unrelated fields stay empty for the user", () => {
  assert.deepEqual(got(wire(["research"], "gtm")), {});
  assert.deepEqual(got(wire(["research"], "review")), {});
  assert.deepEqual(got(wire(["research"], "coldcraft")), {});
});

test("a repository link or the user's own site is not just any URL", () => {
  assert.deepEqual(got(wire(["leadhound"], "review")), {});
  const up = outs(["leadhound"]);
  const inputs = flattenSchema(obj({ repo_url: { type: "string", format: "uri" }, your_website_url: s }), "in");
  const domain = up.find((f) => f.path === "s1.leads[].domain")!;
  assert.equal(compat(up, inputs).mappings.length, 0);
  assert.equal(checkedLink(domain, up, inputs.find((f) => f.path === "repo_url")!, inputs), null);
});

test("lists are still found by the builder's candidate index", () => {
  assert.deepEqual(feedsTypes("json"), ["json"]);
});

test("a suggested link is checked against both schemas", () => {
  const up = outs(["leadhound"]);
  const src = (path: string) => up.find((f) => f.path === path)!;
  const inputs = flattenSchema(obj({ prospects: list(lead), offer: s, recipient: { type: "string", format: "email" }, website: { type: "string", format: "uri" }, limit: n }), "in");
  const input = (path: string) => inputs.find((f) => f.path === path)!;
  const link = (a: string, b: string) => checkedLink(src(a), up, input(b), inputs);
  assert.equal(link("s1.leads", "prospects")?.source, "s1.leads", "a differently named list with the same items");
  assert.equal(link("s1.leads[].email", "offer"), null);
  assert.equal(link("s1.leads[].contact_name", "offer"), null);
  assert.equal(link("s1.leads[].email", "recipient")?.transform, "first_item");
  assert.equal(link("s1.leads[].domain", "website")?.transform, "domain_to_url");
  assert.equal(link("s1.total_found", "limit")?.transform, "none");
  assert.equal(link("s1.leads[].company", "limit"), null);
});

const mk = (name: Name): AgentLite => ({ id: `id-${name}`, slug: name, name, status: "active", inputSchemaJson: JSON.stringify(A[name].in), outputSchemaJson: JSON.stringify(A[name].out) });
function memDb() {
  const rows = new Map<string, StoredPipeline>();
  const db: PipelineDb = {
    async getPipeline(id) { const r = rows.get(id); return r ? structuredClone(r) : null; },
    async agentsBySlug(slugs) { return new Map((slugs as Name[]).filter((x) => x in A).map((x) => [x, mk(x)])); },
    async insertPipeline(p) { rows.set("p1", { id: "p1", ...structuredClone(p) }); return "p1"; },
    async patchPipeline(id, p) { Object.assign(rows.get(id)!, structuredClone(p)); },
  };
  return { db, rows };
}
const add = (...names: Name[]) => names.map((slug) => ({ op: "add" as const, slug }));

test("an agent is never connected to its own output", async () => {
  const { db, rows } = memDb();
  await applyOpsCore(db, "u1", { ops: add("firmoscope", "firmoscope") });
  assert.deepEqual(JSON.parse(rows.get("p1")!.steps[1].mappingsJson), []);
});

test("the model is asked only about what is still open, and bad answers are dropped", async () => {
  const { db, rows } = memDb();
  await applyOpsCore(db, "u1", { ops: add("research", "gtm") });
  const plan = await linkPlanCore(db, "u1", "p1");
  assert.ok(plan.ok);
  assert.deepEqual(plan.requests.map((r) => r.stepId), ["s2"]);
  assert.deepEqual(plan.requests[0].inputs.map((i) => i.name), ["product", "businessModel", "stage"]);
  const r = await setLinksCore(db, "u1", {
    pipelineId: "p1",
    links: [
      { stepId: "s2", input: "product", source: "s1.report" },
      { stepId: "s2", input: "stage", source: "s9.nothing" },
      { stepId: "s2", input: "not_an_input", source: "s1.report" },
      { stepId: "s1", input: "topic", source: "s1.report" },
    ],
  });
  assert.ok(r.ok);
  assert.equal(r.applied, 1);
  assert.deepEqual(JSON.parse(rows.get("p1")!.steps[1].mappingsJson).map((m: { input: string }) => m.input), ["product"]);
  assert.equal((await linkPlanCore(db, "u2", "p1")).ok, false);
});

test("a copied list reaches the next agent whole", () => {
  const c = wire(["leadhound"], "coldcraft");
  const leads = [{ company: "Acme" }, { company: "Globex" }];
  assert.deepEqual(resolveInput(c.mappings, { s1: { leads } }).leads, leads);
});
