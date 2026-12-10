/**
 * Pipeline schema intelligence. Pure functions, no imports: shared by Convex (index maintenance) and the client
 * (ranking + mapping). Turns an agent's JSON Schemas into flat, semantically typed fields and decides which output
 * fields can feed which input fields.
 */

export type SemType =
  | "url"
  | "domain"
  | "email"
  | "markdown"
  | "text"
  | "company_name"
  | "person_name"
  | "file_base64"
  | "file_name"
  | "number"
  | "boolean"
  | "choice"
  | "json";

export type FlatField = {
  /** Dotted path. Array levels end in `[]`: `jobs[].company`. */
  path: string;
  /** Last path segment, no brackets. */
  key: string;
  type: "string" | "number" | "boolean" | "array" | "object" | "unknown";
  sem: SemType;
  /** Required all the way up the path. */
  required: boolean;
  hasDefault: boolean;
  defaultValue?: unknown;
  enumValues?: string[];
  description?: string;
  /** True when the path crosses an array: the value is one item of a list. */
  inArray: boolean;
};

type Json = Record<string, unknown>;
const MAX_DEPTH = 3;
const MAX_FIELDS = 60;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function typeOf(s: Json): FlatField["type"] {
  const t = Array.isArray(s.type) ? (s.type as unknown[]).find((x) => x !== "null") : s.type;
  if (t === "string" || t === "number" || t === "boolean" || t === "array" || t === "object") return t;
  if (t === "integer") return "number";
  if (s.properties) return "object";
  if (s.items) return "array";
  if (Array.isArray(s.enum)) return "string";
  return "unknown";
}

const TEXTY_OUT = /(report|answer|plan|battlecard|body|verdict|summary|response|content|markdown|analysis|positioning|comparison|sentiment|text|article|draft|output|result|message|email)$/i;

/** Decides what a field means. A creator-set `x-catelog-type` always wins; the rest is inferred from name and hints. */
export function inferSem(key: string, s: Json, side: "in" | "out"): SemType {
  const declared = s["x-catelog-type"];
  if (typeof declared === "string") return declared as SemType;
  const k = key.toLowerCase();
  const d = typeof s.description === "string" ? s.description.toLowerCase() : "";
  const t = typeOf(s);
  if (Array.isArray(s.enum)) return "choice";
  if (t === "number") return "number";
  if (t === "boolean") return "boolean";
  if (t === "array" || t === "object") return "json";
  if (s.format === "uri" || s.format === "url") return "url";
  if (s.format === "email") return "email";
  if (/base64/.test(k) || /base64/.test(d)) return "file_base64";
  if (/(file|resume|cv)_?name$|filename$/.test(k)) return "file_name";
  if (/domain/.test(k)) return "domain";
  if (/(^|_)(url|uri|link|website|site)(_|$)|url$/.test(k)) return "url";
  if (/email/.test(k) && !TEXTY_OUT.test(k)) return "email";
  if (/company|organi[sz]ation|brand/.test(k)) return "company_name";
  if (/(lead|person|contact|candidate|author)_?name$|^name$/.test(k)) return "person_name";
  if (side === "out" && TEXTY_OUT.test(k)) return "markdown";
  if (side === "out" && typeof s.description === "string" && /markdown|report/i.test(d)) return "markdown";
  return "text";
}

/** Flattens a JSON Schema (string or object) into a field list. Never throws: a bad schema gives []. */
export function flattenSchema(schema: string | unknown, side: "in" | "out"): FlatField[] {
  let root: unknown = schema;
  if (typeof schema === "string") {
    try {
      root = JSON.parse(schema);
    } catch {
      return [];
    }
  }
  if (!isObj(root)) return [];
  const out: FlatField[] = [];

  const walk = (node: Json, prefix: string, depth: number, parentRequired: boolean, inArray: boolean) => {
    const props = isObj(node.properties) ? node.properties : null;
    if (!props) return;
    const req = new Set(Array.isArray(node.required) ? (node.required as string[]) : []);
    for (const [key, raw] of Object.entries(props)) {
      if (out.length >= MAX_FIELDS) return;
      if (!isObj(raw)) continue;
      const path = prefix ? `${prefix}.${key}` : key;
      const t = typeOf(raw);
      const required = parentRequired && req.has(key);
      out.push({
        path,
        key,
        type: t,
        sem: inferSem(key, raw, side),
        required,
        hasDefault: raw.default !== undefined,
        defaultValue: raw.default,
        enumValues: Array.isArray(raw.enum) ? (raw.enum as unknown[]).map(String) : undefined,
        description: typeof raw.description === "string" ? raw.description : undefined,
        inArray,
      });
      if (depth >= MAX_DEPTH) continue;
      if (t === "object") walk(raw, path, depth + 1, required, inArray);
      if (t === "array" && isObj(raw.items) && typeOf(raw.items) === "object") {
        walk(raw.items, `${path}[]`, depth + 1, required, true);
      }
    }
  };
  walk(root, "", 0, true, false);
  return out;
}

// ─── Compatibility ──────────────────────────────────────────────────

export type Transform = "none" | "domain_to_url" | "url_to_domain" | "first_item" | "to_string" | "to_json";

export type Mapping = {
  /** Target input field path. */
  input: string;
  /** Source output field path, or null when the field is filled by its schema default. */
  source: string | null;
  transform: Transform;
  /** 0..1, how good the match is. */
  score: number;
  kind: "direct" | "coerce" | "default";
};

export type Tier = "direct" | "coercible" | "needs_input" | "incompatible";

export type Compat = {
  tier: Tier;
  /** Required inputs filled / required inputs. 1 when the agent has none. */
  coverage: number;
  mappings: Mapping[];
  /** Required inputs with no source and no default: the user fills these in at run time. */
  unfilled: string[];
  /** 0..1 ranking score. */
  score: number;
};

const TEXT_LIKE: SemType[] = ["markdown", "text", "url", "domain", "email", "company_name", "person_name"];
const MIN_SCORE = 0.4;

/** Can an output of meaning `from` go into an input of meaning `to`, and how well? */
export function semScore(from: FlatField, to: FlatField): { score: number; transform: Transform } | null {
  const a = from.sem;
  const b = to.sem;
  if (b === "choice" || b === "boolean" || b === "number" || b === "json" || b === "file_name") return null;
  if (a === b) {
    // Same meaning. Generic text-to-text is the weakest exact match, so specific pairs outrank it.
    return { score: a === "text" ? 0.6 : a === "markdown" ? 0.8 : 1, transform: "none" };
  }
  if (a === "domain" && b === "url") return { score: 0.85, transform: "domain_to_url" };
  if (a === "url" && b === "domain") return { score: 0.8, transform: "url_to_domain" };
  if (a === "company_name" && b === "domain") return null;
  if (b === "text") {
    if (a === "markdown") return { score: 0.8, transform: "none" };
    if (TEXT_LIKE.includes(a)) return { score: 0.5, transform: "none" };
    if (a === "number") return { score: 0.3, transform: "to_string" };
    return null;
  }
  if (b === "markdown" && (a === "text" || a === "url")) return { score: 0.5, transform: "none" };
  if (b === "company_name" && a === "text") return { score: 0.45, transform: "none" };
  return null;
}

function nameBonus(from: FlatField, to: FlatField): number {
  const n = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  return n(from.key) === n(to.key) ? 0.1 : 0;
}

/**
 * Which of `upstream` outputs can fill each required input of `target`. A source may be any field of any earlier
 * step: pass the union of their outputs (paths prefixed with the step id by the caller).
 */
export function compat(upstream: FlatField[], targetIn: FlatField[]): Compat {
  const mappings: Mapping[] = [];
  const unfilled: string[] = [];
  // Only top-level inputs are fillable: nested input objects are rare and are filled as a whole by the user.
  const inputs = targetIn.filter((f) => !f.path.includes(".") && !f.path.includes("[]"));
  const required = inputs.filter((f) => f.required);

  // Best source per input, strongest matches first. A source already used loses weight, so one long report is
  // not poured into every free-text field.
  const candidates = inputs.map((input) => {
    const list: Array<Mapping & { out: FlatField }> = [];
    for (const out of upstream) {
      const m = semScore(out, input);
      if (!m) continue;
      let score = m.score + nameBonus(out, input);
      let transform = m.transform;
      let kind: Mapping["kind"] = transform === "none" ? "direct" : "coerce";
      if (out.inArray) {
        // One item of a list feeds a single value: v1 takes the first item and says so.
        transform = transform === "none" ? "first_item" : transform;
        kind = "coerce";
        score -= 0.15;
      }
      if (score < MIN_SCORE) continue;
      list.push({ input: input.path, source: out.path, transform, score: Math.min(1, score), kind, out });
    }
    list.sort((x, y) => y.score - x.score);
    return { input, list };
  });
  candidates.sort((x, y) => (y.list[0]?.score ?? 0) - (x.list[0]?.score ?? 0));
  const used = new Set<string>();
  for (const { input, list } of candidates) {
    const pick = list
      // An optional field never reuses a source: it would just duplicate the value into a field nobody asked for
      .filter((c) => input.required || !used.has(c.source as string))
      .map((c) => ({ c, adj: c.score - (used.has(c.source as string) ? 0.45 : 0) }))
      .filter((x) => x.adj >= MIN_SCORE)
      .sort((x, y) => y.adj - x.adj)[0];
    if (pick) {
      const { out: _out, ...m } = pick.c;
      mappings.push(m);
      used.add(m.source as string);
    } else if (input.hasDefault && input.required) {
      mappings.push({ input: input.path, source: null, transform: "none", score: 1, kind: "default" });
    } else if (input.required) {
      unfilled.push(input.path);
    }
  }

  const filledRequired = required.filter((r) => mappings.some((m) => m.input === r.path)).length;
  const coverage = required.length === 0 ? 1 : filledRequired / required.length;
  const real = mappings.filter((m) => m.kind !== "default");
  const avg = real.length ? real.reduce((s, m) => s + m.score, 0) / real.length : 0;
  const score = real.length ? 0.6 * coverage + 0.4 * avg : 0;

  let tier: Tier;
  if (real.length === 0) tier = "incompatible";
  else if (unfilled.length > 0) tier = "needs_input";
  else tier = real.every((m) => m.kind === "direct") ? "direct" : "coercible";

  return { tier, coverage, mappings, unfilled, score };
}

/** Semantic types of an agent's required inputs that have no default: what the inverted index is keyed on. */
export function acceptedTypes(inputs: FlatField[]): SemType[] {
  const set = new Set<SemType>();
  for (const f of inputs) {
    if (f.path.includes(".") || f.path.includes("[]")) continue;
    if (f.required && !f.hasDefault) set.add(f.sem);
  }
  return [...set];
}

/**
 * Every input meaning that an output of meaning `sem` could fill. Used to know which index buckets to read for a
 * given upstream: the inverse of `semScore`.
 */
export function feedsTypes(sem: SemType): SemType[] {
  const all: SemType[] = ["url", "domain", "email", "markdown", "text", "company_name", "person_name", "file_base64"];
  return all.filter((to) => semScore({ sem } as FlatField, { sem: to } as FlatField) !== null);
}

// ─── Resolving a mapping at run time ────────────────────────────────

function getPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const seg of path.split(".")) {
    if (cur === undefined || cur === null) return undefined;
    const isList = seg.endsWith("[]");
    const key = isList ? seg.slice(0, -2) : seg;
    cur = (cur as Json)[key];
    if (isList) cur = Array.isArray(cur) ? cur[0] : undefined;
  }
  return cur;
}

export function applyTransform(v: unknown, t: Transform): unknown {
  if (v === undefined || v === null) return undefined;
  switch (t) {
    case "domain_to_url": {
      const s = String(v).trim();
      return /^https?:\/\//i.test(s) ? s : `https://${s}`;
    }
    case "url_to_domain": {
      try {
        return new URL(/^https?:\/\//i.test(String(v)) ? String(v) : `https://${v}`).hostname;
      } catch {
        return String(v);
      }
    }
    case "to_string":
      return String(v);
    case "to_json":
      return typeof v === "string" ? v : JSON.stringify(v);
    default:
      return v;
  }
}

/**
 * Builds the next agent's input from earlier outputs.
 * `sources` maps a source path to the object it is read from; paths look like `<stepId>.<field>`.
 * `manual` holds values the user typed for unfilled fields and overrides.
 */
export function resolveInput(
  mappings: Mapping[],
  outputs: Record<string, unknown>,
  manual: Record<string, unknown> = {},
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const m of mappings) {
    if (m.source === null) continue;
    const dot = m.source.indexOf(".");
    const stepId = m.source.slice(0, dot);
    const field = m.source.slice(dot + 1);
    const raw = getPath(outputs[stepId], field);
    const v = applyTransform(raw, m.transform === "first_item" ? "none" : m.transform);
    if (v !== undefined) result[m.input] = v;
  }
  for (const [k, v] of Object.entries(manual)) if (v !== undefined && v !== "") result[k] = v;
  return result;
}

// ─── Step inputs (shared by the builder and the server) ─────────────

/** Top-level inputs a person can fill. File uploads are not offered in pipelines. */
export const editableInputs = (inputs: FlatField[]) =>
  inputs.filter((f) => !f.path.includes(".") && !f.path.includes("[]") && f.sem !== "file_base64" && f.sem !== "file_name");

const isMapped = (mappings: Mapping[], path: string) => mappings.some((m) => m.input === path && m.source);
const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** Required inputs with no default, no mapped source and nothing typed. Names, for the error message. */
export function missingInputs(inputs: FlatField[], mappings: Mapping[], manual: Record<string, unknown>): string[] {
  return editableInputs(inputs)
    .filter((f) => f.required && !f.hasDefault && !isMapped(mappings, f.path) && isEmpty(manual[f.path]))
    .map((f) => f.key);
}

/** Form strings -> the values their schema expects, plus defaults for unmapped fields left empty. */
export function coerceManual(inputs: FlatField[], mappings: Mapping[], raw: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of editableInputs(inputs)) {
    const value = raw[f.path];
    if (value !== undefined && value !== "") {
      if (f.type === "number") out[f.path] = value.trim() === "" ? undefined : Number(value);
      else if (f.type === "boolean") out[f.path] = value === "true";
      else if (f.sem === "json") {
        try {
          out[f.path] = JSON.parse(value);
        } catch {
          out[f.path] = value;
        }
      } else out[f.path] = value;
    } else if (f.hasDefault && !isMapped(mappings, f.path)) out[f.path] = f.defaultValue;
  }
  return out;
}
