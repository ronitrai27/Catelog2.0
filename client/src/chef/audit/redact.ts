/**
 * What goes into the audit table is cleaned first: contact details and keys are masked, long text is cut, and
 * characters Postgres cannot store are removed (one of them would lose the whole batch). Runs at write time, after
 * the reply, never while the user waits.
 */
const MAX_STRING = 4_000;
const MAX_ITEMS = 50;
const MAX_DEPTH = 6;

const RULES: [RegExp, string | ((m: string) => string)][] = [
  [/\b(?:sk-[A-Za-z0-9_-]{16,}|lsv2_[A-Za-z0-9_]+|gsk_[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g, "[secret]"],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/-]{16,}=*/g, "Bearer [secret]"],
  [/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, "[email]"],
  // only runs with 10 or more digits: dates and counts stay readable
  [/(?<![\w.-])\+?\d[\d ().-]{8,}\d(?![\w.-])/g, (m) => (m.replace(/\D/g, "").length >= 10 ? "[phone]" : m)],
];

export function redactText(text: string): string {
  // cut first, so the masking never scans an unbounded string
  let out = text.length > MAX_STRING ? `${text.slice(0, MAX_STRING)}…[cut ${text.length - MAX_STRING}]` : text;
  for (const [re, to] of RULES) out = typeof to === "string" ? out.replace(re, to) : out.replace(re, to);
  // NUL and half surrogate pairs are refused by jsonb
  return out.replace(/\u0000/g, "").toWellFormed();
}

export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[deep]";
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => redact(v, depth + 1));
  return Object.fromEntries(Object.entries(value).slice(0, MAX_ITEMS).map(([k, v]) => [redactText(k), redact(v, depth + 1)]));
}
