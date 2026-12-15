/**
 * Pipeline editing for the chat agent (and anything else that edits a saved pipeline without the builder UI).
 * No Convex imports: the database sits behind the small `PipelineDb` interface, so the whole thing is unit
 * tested with an in-memory store. `convex/pipelines.ts` adapts it to a real ctx.
 *
 * Rules:
 *  - Every call is all-or-nothing: if any op or value is invalid nothing is saved and the error says what to fix.
 *  - Step order is the run order. A step may read only from steps before it.
 *  - After any structural change the wiring is refreshed: a mapping that is still valid is kept, an input with no
 *    valid mapping gets the best match from `compat()`.
 *  - What the user typed is stored as form strings (the builder's format) and is typed at run time.
 */
import { checkedLink, coerceManual, compat, editableInputs, flattenSchema, missingInputs, type FlatField, type Mapping } from "./pipelineIO";
import { stepPrice } from "./pipelinePrice";
import type { PlanMicros } from "../../src/lib/agent-display";

export const MAX_STEPS = 10;
const MAX_STEP_JSON = 20_000;
const STEP_ID = /^[A-Za-z0-9_-]{1,16}$/;

export type Op =
  | { op: "add"; slug: string; at?: number; stepId?: string }
  | { op: "remove"; stepId: string }
  | { op: "move"; stepId: string; to: number }
  | { op: "replace"; stepId: string; slug: string }
  | { op: "rename"; name: string };

export type AgentLite = {
  id: string;
  slug: string;
  name: string;
  status: string;
  selfHosted?: boolean;
  description?: string;
  inputSchemaJson: string;
  outputSchemaJson: string;
  /** Maximum cost of one run in credits, only when the reader was asked to price. */
  holdCredits?: number | null;
  /** Per-unit plans only: the step is priced from its count instead of `holdCredits`. */
  unitPlan?: PlanMicros | null;
};

export type StoredStep = { stepId: string; agentId: string; agentSlug: string; mappingsJson: string; manualJson: string };
export type StoredPipeline = { id: string; userId: string; name: string; steps: StoredStep[] };

export interface PipelineReader {
  getPipeline(id: string): Promise<StoredPipeline | null>;
  agentsBySlug(slugs: string[], opts?: { price?: boolean }): Promise<Map<string, AgentLite>>;
}
export interface PipelineDb extends PipelineReader {
  insertPipeline(p: { userId: string; name: string; steps: StoredStep[] }): Promise<string>;
  patchPipeline(id: string, p: { name: string; steps: StoredStep[] }): Promise<void>;
}

export type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });

type WStep = { stepId: string; agentId: string; slug: string; mappings: Mapping[]; manual: Record<string, string> };
type Work = { name: string; steps: WStep[] };

const parse = <T>(json: string, fallback: T): T => {
  try {
    const v = JSON.parse(json);
    return v === null || typeof v !== typeof fallback ? fallback : (v as T);
  } catch {
    return fallback;
  }
};
const cleanName = (n: string) => n.trim().slice(0, 80) || "Untitled pipeline";

function toWork(p: StoredPipeline): Work {
  return {
    name: p.name,
    steps: p.steps.map((s) => ({
      stepId: s.stepId,
      agentId: s.agentId,
      slug: s.agentSlug,
      mappings: parse<Mapping[]>(s.mappingsJson, []),
      manual: parse<Record<string, string>>(s.manualJson, {}),
    })),
  };
}
const toStored = (w: Work): StoredStep[] =>
  w.steps.map((s) => ({ stepId: s.stepId, agentId: s.agentId, agentSlug: s.slug, mappingsJson: JSON.stringify(s.mappings), manualJson: JSON.stringify(s.manual) }));

const inputsOf = (a?: AgentLite) => (a ? flattenSchema(a.inputSchemaJson, "in") : []);
const outputsOf = (a?: AgentLite) => (a ? flattenSchema(a.outputSchemaJson, "out") : []);

// ─── Wiring ─────────────────────────────────────────────────────────

type Upstream = FlatField & { slug: string; agentName: string };

/** Everything the steps before `index` produce, as `<stepId>.<field>`. Never the step's own agent: no self-wiring. */
function upstreamOf(steps: WStep[], agents: Map<string, AgentLite>, index: number): Upstream[] {
  const self = steps[index]?.slug;
  return steps.slice(0, index).flatMap((s, step) => {
    const a = agents.get(s.slug);
    if (s.slug === self) return [];
    return outputsOf(a).map((f) => ({ ...f, path: `${s.stepId}.${f.path}`, step, slug: s.slug, agentName: a?.name ?? s.slug }));
  });
}

/** Keeps mappings that still point at an earlier step's real output, and fills every other input from `compat()`. */
export function rewire(steps: WStep[], agents: Map<string, AgentLite>): void {
  for (const [index, s] of steps.entries()) {
    const agent = agents.get(s.slug);
    const upstream = upstreamOf(steps, agents, index);
    const paths = new Set(upstream.map((f) => f.path));
    const inputs = inputsOf(agent);
    const kept = s.mappings.filter((m) => {
      if (!inputs.some((f) => f.path === m.input)) return false;
      return m.source === null || paths.has(m.source);
    });
    if (agent) {
      for (const m of compat(upstream, inputs).mappings) if (!kept.some((k) => k.input === m.input)) kept.push(m);
    }
    s.mappings = kept;
  }
}

function nextStepId(steps: WStep[]): string {
  const used = new Set(steps.map((s) => s.stepId));
  for (let i = 1; ; i++) if (!used.has(`s${i}`)) return `s${i}`;
}

const stepList = (steps: WStep[]) => steps.map((s) => s.stepId).join(", ") || "none yet";

// ─── Ops ────────────────────────────────────────────────────────────

function usable(agent: AgentLite | undefined, slug: string): Fail | null {
  if (!agent) return fail("AGENT_NOT_FOUND", `No agent "${slug}". Search the marketplace and use an exact slug.`);
  if (agent.selfHosted) return fail("AGENT_UNAVAILABLE", `${agent.name} is self-hosted and can't run inside a pipeline.`);
  if (agent.status !== "active") return fail("AGENT_UNAVAILABLE", `${agent.name} is not accepting runs right now.`);
  return null;
}

/** Applies ops in order to an in-memory copy. Returns the log of what changed, or the first problem. */
export function applyOpsTo(work: Work, ops: Op[], agents: Map<string, AgentLite>): { ok: true; log: string[] } | Fail {
  const log: string[] = [];
  const find = (stepId: string) => work.steps.findIndex((s) => s.stepId === stepId);
  const clampAt = (n: number | undefined, len: number) => (n === undefined || !Number.isFinite(n) ? len : Math.max(0, Math.min(len, Math.trunc(n))));

  for (const [i, op] of ops.entries()) {
    const at = `Op ${i + 1} (${op.op})`;
    switch (op.op) {
      case "add": {
        const agent = agents.get(op.slug);
        const bad = usable(agent, op.slug);
        if (bad) return fail(bad.code, `${at}: ${bad.message}`);
        if (work.steps.length >= MAX_STEPS) return fail("TOO_MANY_STEPS", `${at}: a pipeline has at most ${MAX_STEPS} steps.`);
        let stepId = op.stepId?.trim();
        if (stepId) {
          if (!STEP_ID.test(stepId)) return fail("INVALID", `${at}: stepId must be 1-16 letters, digits, - or _.`);
          if (find(stepId) >= 0) return fail("INVALID", `${at}: step id "${stepId}" is already used.`);
        } else stepId = nextStepId(work.steps);
        const idx = clampAt(op.at, work.steps.length);
        work.steps.splice(idx, 0, { stepId, agentId: agent!.id, slug: agent!.slug, mappings: [], manual: {} });
        log.push(`Added ${agent!.name} as step ${idx + 1} (${stepId}).`);
        break;
      }
      case "remove": {
        const idx = find(op.stepId);
        if (idx < 0) return fail("STEP_NOT_FOUND", `${at}: no step "${op.stepId}". Steps: ${stepList(work.steps)}.`);
        const [gone] = work.steps.splice(idx, 1);
        log.push(`Removed ${agents.get(gone.slug)?.name ?? gone.slug} (${gone.stepId}).`);
        break;
      }
      case "move": {
        const idx = find(op.stepId);
        if (idx < 0) return fail("STEP_NOT_FOUND", `${at}: no step "${op.stepId}". Steps: ${stepList(work.steps)}.`);
        const [s] = work.steps.splice(idx, 1);
        const to = clampAt(op.to, work.steps.length);
        work.steps.splice(to, 0, s);
        log.push(`Moved ${agents.get(s.slug)?.name ?? s.slug} to position ${to + 1}.`);
        break;
      }
      case "replace": {
        const idx = find(op.stepId);
        if (idx < 0) return fail("STEP_NOT_FOUND", `${at}: no step "${op.stepId}". Steps: ${stepList(work.steps)}.`);
        const agent = agents.get(op.slug);
        const bad = usable(agent, op.slug);
        if (bad) return fail(bad.code, `${at}: ${bad.message}`);
        const keys = new Set(editableInputs(inputsOf(agent)).map((f) => f.path));
        const s = work.steps[idx];
        const old = agents.get(s.slug)?.name ?? s.slug;
        // A new agent has its own inputs: wiring is rebuilt, typed values survive only where the field name matches
        work.steps[idx] = { stepId: s.stepId, agentId: agent!.id, slug: agent!.slug, mappings: [], manual: Object.fromEntries(Object.entries(s.manual).filter(([k]) => keys.has(k))) };
        log.push(`Replaced ${old} with ${agent!.name} in step ${idx + 1}.`);
        break;
      }
      case "rename": {
        work.name = cleanName(op.name);
        log.push(`Renamed the pipeline to "${work.name}".`);
        break;
      }
      default:
        return fail("INVALID", `${at}: unknown op.`);
    }
  }
  return { ok: true, log };
}

// ─── View ───────────────────────────────────────────────────────────

export type FieldView = {
  key: string;
  type: string;
  defaultText?: string;
  required: boolean;
  hasDefault: boolean;
  description?: string;
  choices?: string[];
  /** Where the value comes from at run time. */
  from: { kind: "step"; stepId: string; field: string } | { kind: "default" } | null;
  /** What the user typed, as text. */
  value: string | null;
  missing: boolean;
};
export type StepView = {
  stepId: string;
  position: number;
  slug: string;
  name: string;
  available: boolean;
  /** True when at least one input is filled from an earlier step. Always false for step 1. */
  connected: boolean;
  fields: FieldView[];
  missing: string[];
  /** A filled value the agent's price rules refuse (more items than it sells per run). */
  problem: string | null;
  holdCredits: number | null;
};
export type PipelineView = {
  id: string;
  name: string;
  steps: StepView[];
  ready: boolean;
  maxCredits: number | null;
  warnings: string[];
  text: string;
};

const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Above this many unfilled fields in the whole pipeline, descriptions are dropped so the text stays small. */
const DESCRIBED_FIELDS = 16;
const CHOICES_SHOWN = 8;

/** A field in a few words: `count (number, default 10: How many leads you want)`. Names are never left out. */
function fieldHint(f: FieldView, withAbout: boolean): string {
  const line = (s: string, n: number) => short(s.replace(/\s+/g, " ").trim(), n);
  const kind = f.choices?.length
    ? `one of ${f.choices.slice(0, CHOICES_SHOWN).map((c) => line(c, 30)).join("/")}${f.choices.length > CHOICES_SHOWN ? "/…" : ""}`
    : f.type === "unknown" ? "" : f.type === "string" ? "text" : f.type;
  const facts = [kind, f.defaultText !== undefined ? `default ${line(f.defaultText, 30)}` : ""].filter(Boolean).join(", ");
  const about = withAbout && f.description ? line(f.description, 80) : "";
  const inside = [facts, about].filter(Boolean).join(": ");
  return inside ? `${f.key} (${inside})` : f.key;
}

export function describe(id: string, work: Work, agents: Map<string, AgentLite>): PipelineView {
  const warnings: string[] = [];
  const steps: StepView[] = work.steps.map((s, i) => {
    const agent = agents.get(s.slug);
    const inputs = inputsOf(agent);
    const name = agent?.name ?? s.slug;
    const available = !!agent && !agent.selfHosted && agent.status === "active";
    if (!available) warnings.push(`Step ${i + 1} (${name}) can't run right now: replace or remove it.`);
    const missing = missingInputs(inputs, s.mappings, s.manual);
    const fields: FieldView[] = editableInputs(inputs)
      .map((f): FieldView => {
        const m = s.mappings.find((x) => x.input === f.path);
        const typed = s.manual[f.path];
        const has = typed !== undefined && String(typed).trim() !== "";
        return {
          key: f.key,
          type: f.type,
          ...(f.hasDefault && f.defaultValue !== null ? { defaultText: typeof f.defaultValue === "object" ? JSON.stringify(f.defaultValue) : String(f.defaultValue) } : {}),
          required: f.required,
          hasDefault: f.hasDefault,
          description: f.description,
          choices: f.enumValues,
          from: m ? (m.source ? { kind: "step", stepId: m.source.slice(0, m.source.indexOf(".")), field: m.source.slice(m.source.indexOf(".") + 1) } : { kind: "default" }) : null,
          value: has ? String(typed) : null,
          missing: missing.includes(f.key),
        };
      })
      .sort((a, b) => Number(b.required) - Number(a.required));
    const connected = s.mappings.some((m) => m.source !== null);
    if (i > 0 && available && !connected) warnings.push(`Step ${i + 1} (${name}) takes nothing from the steps before it: its inputs are all yours to fill.`);
    const priced = agent?.unitPlan ? stepPrice(agent.unitPlan, s.mappings, s.manual, agent.inputSchemaJson) : null;
    if (priced?.problem) warnings.push(`Step ${i + 1} (${name}): ${priced.problem}`);
    return { stepId: s.stepId, position: i + 1, slug: s.slug, name, available, connected, fields, missing, problem: priced?.problem ?? null, holdCredits: priced ? priced.credits : (agent?.holdCredits ?? null) };
  });

  const priced = steps.every((s) => s.holdCredits !== null);
  const maxCredits = steps.length && priced ? Math.round(steps.reduce((t, s) => t + (s.holdCredits as number), 0) * 100) / 100 : null;
  const ready = steps.length > 0 && steps.every((s) => s.available && s.missing.length === 0 && !s.problem);

  const nameOf = (stepId: string) => steps.find((s) => s.stepId === stepId)?.name ?? stepId;
  const optionalOf = (s: StepView) => s.fields.filter((f) => f.value === null && !f.missing && f.from?.kind !== "step");
  const withAbout = steps.reduce((n, s) => n + s.missing.length + optionalOf(s).length, 0) <= DESCRIBED_FIELDS;
  const lines = steps.map((s) => {
    const fed = s.fields.filter((f) => f.from?.kind === "step");
    const set = s.fields.filter((f) => f.value !== null);
    const parts: string[] = [];
    if (fed.length) parts.push(`gets ${fed.map((f) => `${f.key} from ${nameOf((f.from as { stepId: string }).stepId)}`).join(", ")}`);
    if (set.length) parts.push(`set: ${set.map((f) => `${f.key}=${short(f.value as string, 40)}`).join(", ")}`);
    const needs = s.fields.filter((f) => f.missing);
    if (needs.length) parts.push(`still needs: ${needs.map((f) => fieldHint(f, withAbout)).join(", ")}`);
    const optional = optionalOf(s);
    if (optional.length) parts.push(`optional, not set: ${optional.map((f) => fieldHint(f, withAbout)).join(", ")}`);
    return `${s.position}. ${s.name} (${s.stepId})${s.available ? "" : " [unavailable]"}${parts.length ? ": " + parts.join("; ") : ""}`;
  });
  const head = `Pipeline "${work.name}": ${steps.length} step${steps.length === 1 ? "" : "s"}${maxCredits !== null ? `, at most ${maxCredits} credits` : ""}.`;
  const tail = steps.length === 0 ? "No steps yet." : ready ? "Ready to run." : `Not ready: ${steps.filter((s) => s.missing.length).map((s) => `${s.name} needs ${s.missing.join(", ")}`).join("; ") || "fix the warnings"}.`;
  const text = [head, ...lines, ...warnings.map((w) => `Warning: ${w}`), tail].join("\n");
  return { id, name: work.name, steps, ready, maxCredits, warnings, text };
}

// ─── Entry points (what the Convex functions call) ──────────────────

const slugsOf = (work: Work, ops: Op[] = []) => [...new Set([...work.steps.map((s) => s.slug), ...ops.flatMap((o) => ("slug" in o ? [o.slug] : []))])];

async function load(db: PipelineReader, userId: string, id: string): Promise<StoredPipeline | Fail> {
  const p = await db.getPipeline(id);
  // Someone else's pipeline looks exactly like a missing one
  if (!p || p.userId !== userId) return fail("NOT_FOUND", "Pipeline not found.");
  return p;
}

export async function applyOpsCore(db: PipelineDb, userId: string, args: { pipelineId?: string; ops: Op[] }) {
  if (!Array.isArray(args.ops) || args.ops.length === 0 || args.ops.length > 30) return fail("INVALID", "Send 1 to 30 ops.");
  let existing: StoredPipeline | null = null;
  if (args.pipelineId) {
    const p = await load(db, userId, args.pipelineId);
    if ("ok" in p) return p;
    existing = p;
  }
  const work: Work = existing ? toWork(existing) : { name: "Untitled pipeline", steps: [] };
  const agents = await db.agentsBySlug(slugsOf(work, args.ops));
  const applied = applyOpsTo(work, args.ops, agents);
  if (!applied.ok) return applied;
  rewire(work.steps, agents);

  const steps = toStored(work);
  if (steps.some((s) => s.mappingsJson.length + s.manualJson.length > MAX_STEP_JSON)) return fail("INVALID", "A step's inputs are too large to save.");
  let id: string;
  if (existing) {
    await db.patchPipeline(existing.id, { name: work.name, steps });
    id = existing.id;
  } else id = await db.insertPipeline({ userId, name: work.name, steps });
  return { ok: true as const, created: !existing, log: applied.log, pipeline: describe(id, work, agents) };
}

export type InputValue = string | number | boolean;

export async function setInputsCore(db: PipelineDb, userId: string, args: { pipelineId: string; stepId: string; values: Record<string, InputValue> }) {
  const p = await load(db, userId, args.pipelineId);
  if ("ok" in p) return p;
  const work = toWork(p);
  const step = work.steps.find((s) => s.stepId === args.stepId);
  if (!step) return fail("STEP_NOT_FOUND", `No step "${args.stepId}". Steps: ${stepList(work.steps)}.`);
  const agents = await db.agentsBySlug(slugsOf(work), { price: true });
  const agent = agents.get(step.slug);
  if (!agent) return fail("AGENT_NOT_FOUND", "This step's agent no longer exists: replace the step first.");

  const fields = editableInputs(inputsOf(agent));
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const problems: string[] = [];
  const next: Record<string, string> = { ...step.manual };
  const entries = Object.entries(args.values ?? {});
  if (entries.length === 0) return fail("INVALID", "No values given.");
  for (const [key, raw] of entries) {
    const f = byKey.get(key);
    if (!f) {
      problems.push(`"${key}" is not an input of ${agent.name} (inputs: ${fields.map((x) => x.key).join(", ")})`);
      continue;
    }
    const value = String(raw).trim();
    if (value === "") {
      delete next[f.path];
      continue;
    }
    if (f.type === "number" && !Number.isFinite(Number(value))) problems.push(`${key} must be a number`);
    else if (f.type === "boolean" && value !== "true" && value !== "false") problems.push(`${key} must be true or false`);
    else if (f.enumValues && !f.enumValues.includes(value)) problems.push(`${key} must be one of ${f.enumValues.join(", ")}`);
    else if (f.sem === "json") {
      try {
        JSON.parse(value);
      } catch {
        problems.push(`${key} must be valid JSON`);
      }
    }
    next[f.path] = value;
  }
  if (agent.unitPlan && !problems.length) {
    const tooMany = stepPrice(agent.unitPlan, step.mappings, next, agent.inputSchemaJson).problem;
    if (tooMany) problems.push(tooMany.replace(/\.$/, ""));
  }
  if (problems.length) return fail("INVALID_VALUE", `${agent.name}: ${problems.join("; ")}.`);
  step.manual = next;
  if (JSON.stringify(next).length > MAX_STEP_JSON) return fail("INVALID", "That step's inputs are too large to save.");

  await db.patchPipeline(p.id, { name: work.name, steps: toStored(work) });
  const view = describe(p.id, work, agents);
  const stepView = view.steps.find((s) => s.stepId === step.stepId)!;
  const typed = coerceManual(inputsOf(agent), step.mappings, step.manual);
  return { ok: true as const, step: stepView, typed, pipeline: view };
}

/** Read-only: the structured view plus a short text. Priced, so `maxCredits` is filled. */
export async function summaryCore(db: PipelineReader, userId: string, pipelineId: string) {
  const p = await load(db, userId, pipelineId);
  if ("ok" in p) return p;
  const work = toWork(p);
  const agents = await db.agentsBySlug(slugsOf(work), { price: true });
  return { ok: true as const, pipeline: describe(p.id, work, agents) };
}

// ─── Matching what the rules could not ──────────────────────────────

export type LinkField = { name: string; type: string; about?: string; items?: string[] };
/** One step's unfilled inputs and everything the steps before it produce: what the matching model is asked about. */
export type LinkRequest = {
  stepId: string;
  agent: string;
  about: string;
  inputs: LinkField[];
  sources: (LinkField & { from: string })[];
};
export type Link = { stepId: string; input: string; source: string };

const clip = (s: string | undefined, n: number) => (s ? s.slice(0, n) : undefined);

function linkField(f: FlatField, all: FlatField[]): LinkField {
  const prefix = `${f.path}${f.type === "array" ? "[]" : ""}.`;
  const items = f.sem === "json" ? all.filter((x) => x.path.startsWith(prefix)).map((x) => x.path.slice(prefix.length)).slice(0, 15) : [];
  const type = f.type === "array" ? `list of ${f.itemType ?? "unknown"}` : f.sem === "text" ? f.type : f.sem;
  return { name: f.path, type, ...(f.description ? { about: clip(f.description, 160) } : {}), ...(items.length ? { items } : {}) };
}

/** Required inputs (after step 1) that nothing fills and the user has not typed. */
const openInputs = (s: WStep, inputs: FlatField[]) =>
  editableInputs(inputs).filter((f) => f.required && !f.hasDefault && !s.mappings.some((m) => m.input === f.path) && !(s.manual[f.path] ?? "").trim());

export async function linkPlanCore(db: PipelineReader, userId: string, pipelineId: string) {
  const p = await load(db, userId, pipelineId);
  if ("ok" in p) return p;
  const work = toWork(p);
  const agents = await db.agentsBySlug(slugsOf(work));
  const requests: LinkRequest[] = work.steps.flatMap((s, i) => {
    const agent = agents.get(s.slug);
    if (!agent || i === 0) return [];
    const inputs = inputsOf(agent);
    const open = openInputs(s, inputs);
    const upstream = upstreamOf(work.steps, agents, i);
    const sources = upstream.filter((f) => f.sem !== "boolean").map((f) => ({ ...linkField(f, upstream), from: f.agentName }));
    if (!open.length || !sources.length) return [];
    return [{ stepId: s.stepId, agent: agent.name, about: clip(agent.description, 400) ?? "", inputs: open.map((f) => linkField(f, inputs)), sources: sources.slice(0, 60) }];
  });
  return { ok: true as const, requests };
}

/** Saves suggested links, each one checked again against the two schemas. Anything impossible is simply left out. */
export async function setLinksCore(db: PipelineDb, userId: string, args: { pipelineId: string; links: Link[] }) {
  const p = await load(db, userId, args.pipelineId);
  if ("ok" in p) return p;
  const work = toWork(p);
  const agents = await db.agentsBySlug(slugsOf(work));
  let applied = 0;
  for (const l of args.links.slice(0, 40)) {
    const i = work.steps.findIndex((s) => s.stepId === l.stepId);
    if (i <= 0) continue;
    const s = work.steps[i];
    const inputs = inputsOf(agents.get(s.slug));
    const input = openInputs(s, inputs).find((f) => f.path === l.input);
    const upstream = upstreamOf(work.steps, agents, i);
    const source = upstream.find((f) => f.path === l.source);
    const mapping = input && source ? checkedLink(source, upstream, input, inputs) : null;
    if (!mapping) continue;
    s.mappings.push(mapping);
    applied++;
  }
  if (applied) await db.patchPipeline(p.id, { name: work.name, steps: toStored(work) });
  return { ok: true as const, applied, pipeline: describe(p.id, work, agents) };
}

export type RunStep = { stepId: string; slug: string; mappingsJson: string; manualJson: string };

/**
 * What a run receives, built on the server from the saved pipeline: typed values with defaults filled in (the same
 * shape the builder's Run button sends). Refuses a pipeline that can't run yet, saying exactly what is missing, so a
 * click on Run in the chat never starts a half-filled chain.
 */
export async function runPayloadCore(db: PipelineReader, userId: string, pipelineId: string) {
  const p = await load(db, userId, pipelineId);
  if ("ok" in p) return p;
  const work = toWork(p);
  if (work.steps.length === 0) return fail("EMPTY", "This pipeline has no steps yet.");
  const agents = await db.agentsBySlug(slugsOf(work), { price: true });
  const view = describe(p.id, work, agents);
  if (!view.ready) {
    const why = view.steps
      .filter((s) => !s.available || s.missing.length || s.problem)
      .map((s) => (!s.available ? `${s.name} can't run right now` : s.missing.length ? `${s.name} needs ${s.missing.join(", ")}` : `${s.name}: ${s.problem!.replace(/\.$/, "")}`));
    return fail("NOT_READY", `Not ready to run: ${why.join("; ")}.`);
  }
  const steps: RunStep[] = work.steps.map((s) => ({
    stepId: s.stepId,
    slug: s.slug,
    mappingsJson: JSON.stringify(s.mappings),
    manualJson: JSON.stringify(coerceManual(inputsOf(agents.get(s.slug)), s.mappings, s.manual)),
  }));
  return { ok: true as const, name: work.name, steps };
}
