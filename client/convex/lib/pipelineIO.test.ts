import { test } from "node:test";
import assert from "node:assert/strict";
import { compat, flattenSchema, acceptedTypes, resolveInput, feedsTypes } from "./pipelineIO";

const S = (properties: object, required: string[] = []) => ({ type: "object", properties, required });
const str = (description?: string) => ({ type: "string", ...(description ? { description } : {}) });

const henry = {
  in: S({ url: str(), prompt: str(), forceBrowser: { type: "boolean", default: false } }),
  out: S({ status: { type: "string", default: "COMPLETED" }, report: str("Audit report in Markdown"), targetUrl: str() }, ["status", "report"]),
};
const competitor = {
  in: S({ competitor_url: str(), your_website_url: str() }, ["competitor_url"]),
  out: S({ competitor_domain: str(), your_domain: str(), battlecard: str(), winning_plays: { type: "array", items: str() } }, ["competitor_domain", "battlecard"]),
};
const writing = {
  in: S({ topic: str(), tier: { type: "string", enum: ["fast", "depth"], default: "fast" }, file_base64: str("base64"), file_name: str() }, ["topic"]),
  out: S({ title: str(), report: str("markdown"), word_count: { type: "number" } }, ["title", "report", "word_count"]),
};
const leadEmail = {
  in: S({ lead_name: str(), company_name: str(), tone: str(), product_role: str() }, ["lead_name", "product_role"]),
  out: S({ subject: str(), body: str() }, ["subject", "body"]),
};
const career = {
  in: S({ prompt: str() }, ["prompt"]),
  out: S({ response: str(), jobs: { type: "array", items: S({ title: str(), company: str(), url: str(), match_score: { type: "number" } }, ["title", "company", "url"]) } }, ["response", "jobs"]),
};
const gtm = {
  in: S({ company_name: str(), target_audience: str(), budget: str() }, ["company_name", "target_audience", "budget"]),
  out: S({ plan: str() }, ["plan"]),
};
const nova = {
  in: S({ prompt: str(), mode: { type: "string", enum: ["fast", "deep"], default: "fast" } }, ["prompt", "mode"]),
  out: S({ answer: str(), mode: str(), duration_seconds: { type: "number" } }, ["answer", "mode", "duration_seconds"]),
};

const out = (a: { out: object }) => flattenSchema(a.out, "out");
const inn = (a: { in: object }) => flattenSchema(a.in, "in");

test("flatten: arrays of objects expose item paths", () => {
  const f = flattenSchema(career.out, "out").map((x) => x.path);
  assert.ok(f.includes("jobs[].company"));
});

test("flatten: bad schema never throws", () => {
  assert.deepEqual(flattenSchema("{nope", "in"), []);
});

test("url -> url is direct and optional fields do not duplicate a used source", () => {
  const c = compat(out(henry), inn(competitor));
  assert.equal(c.tier, "direct");
  assert.equal(c.mappings.find((x) => x.input === "competitor_url")?.source, "targetUrl");
  assert.ok(!c.mappings.some((x) => x.input === "your_website_url"));
});

test("required field with no possible source -> needs_input", () => {
  const c = compat(out(competitor), inn(leadEmail));
  // a battlecard is not the user's "product role": that stays theirs to fill
  assert.deepEqual(c.unfilled, ["lead_name", "product_role"]);
  assert.equal(c.mappings.length, 0);
});

test("domain -> url is a coercion", () => {
  const c = compat(out(competitor), inn(henry));
  const m = c.mappings.find((x) => x.input === "url");
  assert.equal(m?.source, "competitor_domain");
  assert.equal(m?.transform, "domain_to_url");
});

test("report -> topic is direct, tier defaults satisfied, file fields untouched", () => {
  const c = compat(out(henry), inn(writing));
  assert.equal(c.tier, "direct");
  assert.equal(c.mappings.find((x) => x.input === "topic")?.source, "report");
  assert.ok(!c.unfilled.length);
});

test("job list item feeds a single company field via first item", () => {
  const c = compat(out(career), inn(leadEmail));
  const m = c.mappings.find((x) => x.input === "company_name");
  assert.equal(m?.source, "jobs[].company");
  assert.equal(m?.transform, "first_item");
});

test("gtm plan feeds writing office", () => {
  assert.equal(compat(out(gtm), inn(writing)).tier, "direct");
});

test("one report is not poured into several free-text inputs", () => {
  const c = compat(out(gtm), inn(gtm));
  const used = c.mappings.filter((m) => m.source === "plan");
  assert.ok(used.length <= 1);
});

test("nothing text-like upstream -> incompatible", () => {
  const c = compat(flattenSchema(S({ n: { type: "number" } }, ["n"]), "out").slice(0, 0), inn(nova));
  assert.equal(c.tier, "incompatible");
});

test("accepted types ignore fields with defaults", () => {
  assert.deepEqual(acceptedTypes(inn(nova)), ["text"]);
  assert.ok(feedsTypes("markdown").includes("text"));
});

test("resolveInput applies transforms and manual overrides", () => {
  const c = compat(out(competitor).map((f) => ({ ...f, path: `s1.${f.path}` })), inn(henry));
  const r = resolveInput(c.mappings, { s1: { competitor_domain: "stripe.com" } }, { prompt: "audit" });
  assert.equal(r.url, "https://stripe.com");
  assert.equal(r.prompt, "audit");
});
