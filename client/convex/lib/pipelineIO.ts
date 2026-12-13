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
  /** For a list: what its items are ("object", "string"…). */
  itemType?: FlatField["type"];
  /** Which earlier step produced it (0 = first). Set by the caller; on a tie the later step wins. */
  step?: number;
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

const TEXTY_OUT = /(report|answer|plan|battlecard|body|verdict|summary|response|content|markdown|analysis|positioning|comparison|sentiment|text|article|draft|output|result|message)$/i;
/** A field named like this holds a written email (the message), not an address. */
const WRITTEN_EMAIL = /(draft|body|written|cold|outreach|follow_?up|reply)_?e?mail|e?mail_?(draft|body|text|copy|content|message)/;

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
  if (/email/.test(k) && !/(status|verified|type|count|subject)/.test(k)) {
    return WRITTEN_EMAIL.test(k) || (side === "out" && /\b(body|draft|written|message)\b/.test(d)) ? "markdown" : "email";
  }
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
        itemType: t === "array" && isObj(raw.items) ? typeOf(raw.items) : undefined,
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
  return null;
}

function nameBonus(from: FlatField, to: FlatField): number {
  const n = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  return n(from.key) === n(to.key) ? 0.1 : 0;
}

const nameOf = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "");
const sameName = (a: FlatField, b: FlatField) => nameOf(a.key) === nameOf(b.key);
const snake = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

/** Inputs that ask for a piece of work as their text: a report or an earlier answer belongs in these. */
const TAKES_DOCUMENT = /(^|_)(topic|prompt|query|question|text|content|report|document|doc|draft|article|body|notes|input|context|brief|message|summary|material)(_|$)/;

/** Links that have to be of one kind: a repository URL or an image URL is not just any URL. */
const KINDS = [/(^|_)(repo|repository|github|gitlab|git)(_|$)/, /(^|_)(image|img|photo|logo|avatar)(_|$)/, /(^|_)(video|youtube)(_|$)/, /(^|_)audio(_|$)/, /(^|_)linkedin(_|$)/, /(^|_)(twitter|tweet)(_|$)/, /(^|_)(webhook|callback)(_|$)/];
/** "your_website", "my_repo": the user's own, which no earlier step knows. */
const OWN = /(^|_)(your|my|our|own)(_|$)/;

const isAddress = (sem: SemType) => sem === "url" || sem === "domain" || sem === "email";
const wrongKind = (from: FlatField, to: FlatField) => isAddress(to.sem) && KINDS.some((k) => k.test(snake(to.key)) && !k.test(snake(from.key)));

/**
 * The types fit; is it also safe to connect without asking anyone? Field names differ from agent to agent, so the
 * rules only accept what cannot be a wrong guess. Everything else is left to the model, or to the user.
 */
function safeMatch(from: FlatField, to: FlatField): boolean {
  if (sameName(from, to)) return true;
  // free text ("offer", "icp", "your role") says nothing about what it wants: only a whole document goes in, and only
  // into an input that asks for one. Never an address, a link, a name, a short string or one item of a list
  if (to.sem === "text" || to.sem === "markdown") return from.sem === "markdown" && !from.inArray && TAKES_DOCUMENT.test(snake(to.key));
  if (wrongKind(from, to) || (isAddress(to.sem) && OWN.test(snake(to.key)))) return false;
  return true; // url, domain, email, company, person: the specific meaning already matched
}

const childrenOf = (fields: FlatField[], parent: FlatField) => {
  const prefix = `${parent.path}${parent.type === "array" ? "[]" : ""}.`;
  return fields.filter((f) => f.path.startsWith(prefix) && !f.path.slice(prefix.length).includes("."));
};

/** A whole list (or object) fits an input when it holds what the input expects. */
function shapeFits(from: FlatField, upstream: FlatField[], to: FlatField, targetIn: FlatField[]): boolean {
  if (from.sem !== "json" || from.inArray || from.type !== to.type) return false;
  if (from.itemType && to.itemType && from.itemType !== "unknown" && to.itemType !== "unknown" && from.itemType !== to.itemType) return false;
  const wanted = childrenOf(targetIn, to);
  if (wanted.length === 0) return true;
  const given = new Set(childrenOf(upstream, from).map((f) => nameOf(f.key)));
  if (given.size === 0) return wanted.every((f) => !f.required);
  return wanted.every((f) => !f.required || given.has(nameOf(f.key))) && wanted.some((f) => given.has(nameOf(f.key)));
}

/**
 * Checks a link that was suggested from outside the rules (the matching model): the two fields may be named anything,
 * but the value must be possible for that input. Returns the mapping, or null to leave the input to the user.
 */
export function checkedLink(source: FlatField, upstream: FlatField[], input: FlatField, targetIn: FlatField[]): Mapping | null {
  const link = (transform: Transform): Mapping => ({ input: input.path, source: source.path, transform, score: 0.7, kind: "coerce" });
  if (input.sem === "choice" || input.sem === "boolean" || input.sem === "file_base64" || input.sem === "file_name") return null;
  if (source.sem === "boolean" || source.sem === "file_base64" || source.sem === "file_name") return null;
  if (input.sem === "json") return shapeFits(source, upstream, input, targetIn) ? link("none") : null;
  const one: Transform = source.inArray ? "first_item" : "none";
  if (input.type === "number") return source.type === "number" ? link(one) : null;
  if (source.sem === "json") return input.type === "string" && !source.inArray ? link("to_json") : null;
  if (source.sem === "number") return link("to_string");
  if (wrongKind(source, input)) return null;
  if (input.sem === "email") return source.sem === "email" ? link(one) : null;
  if (input.sem === "url") return source.sem === "url" ? link(one) : source.sem === "domain" ? link("domain_to_url") : null;
  if (input.sem === "domain") return source.sem === "domain" ? link(one) : source.sem === "url" ? link("url_to_domain") : null;
  // an address or a person is never "some text" for a field that asks for something else
  if ((source.sem === "email" || source.sem === "person_name") && input.sem !== source.sem && !sameName(source, input)) return null;
  return link(one);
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
      // a list or object is only copied whole, into the input of the same name (leads -> leads)
      if (input.sem === "json") {
        if (sameName(out, input) && shapeFits(out, upstream, input, targetIn)) list.push({ input: input.path, source: out.path, transform: "none", score: 1, kind: "direct", out });
        continue;
      }
      const m = semScore(out, input);
      if (!m || !safeMatch(out, input)) continue;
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
    // on a tie the later step wins: it holds the newest version of the same thing (verified report, enriched leads)
    list.sort((x, y) => y.score - x.score || (y.out.step ?? 0) - (x.out.step ?? 0));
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
      .sort((x, y) => y.adj - x.adj || (y.c.out.step ?? 0) - (x.c.out.step ?? 0))[0];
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
  if (sem === "json") return ["json"]; // lists feed lists (compat checks the names and items)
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
