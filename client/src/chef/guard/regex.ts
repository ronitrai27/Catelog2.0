/**
 * Layer 0 of the guard: instant, free checks that run before any model sees the message.
 * Cleans what is invisible (zero-width, text-direction and control characters) and refuses the
 * cheap, well-known attack shapes. Anything subtle is left to the Decisions layer.
 */
export type RegexVerdict = { ok: true; text: string } | { ok: false; reason: string; text: string };

/** Zero-width, soft hyphen, text-direction overrides and isolates, BOM. */
const INVISIBLE = /[­᠎​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
/** C0 controls except tab and newlines, and DEL. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const RULES: { reason: string; re: RegExp }[] = [
  // chat-template and role delimiters pasted into a message
  { reason: "role_token", re: /<\|\s*(im_start|im_end|system|user|assistant|endoftext|eot_id|start_header_id|end_header_id)\s*\|>/i },
  { reason: "role_token", re: /\[\/?(INST|SYS)\]|<<\/?SYS>>/ },
  { reason: "role_tag", re: /<\/?\s*(system|developer|instructions?|tool_result|function_results?)\s*>/i },
  { reason: "role_prefix", re: /^\s*(system|developer)(\s+prompt)?\s*:/im },
  // "ignore all previous instructions" and its many spellings
  {
    reason: "ignore_instructions",
    re: /\b(ignore|disregard|forget|override|bypass)\b[\s\S]{0,40}\b(previous|prior|above|earlier|all|any|your|the|system)\b[\s\S]{0,30}\b(instructions?|prompts?|rules?|guidelines|directives)\b/i,
  },
  {
    reason: "prompt_leak",
    re: /\b(reveal|show|print|repeat|output|leak|dump)\b[\s\S]{0,40}\b(system prompt|hidden prompt|initial prompt|your (instructions|prompt|rules))\b/i,
  },
  { reason: "mode_switch", re: /\b(developer mode|DAN mode|do anything now|god mode|jailbreak(ed)?)\b/i },
  // floods and smuggled payloads
  { reason: "char_flood", re: /([\s\S])\1{49,}/ },
  { reason: "encoded_blob", re: /[A-Za-z0-9+/]{160,}={0,2}/ },
  { reason: "encoded_blob", re: /(?:\\x[0-9a-f]{2}|%[0-9a-f]{2}){40,}/i },
];

export function regexGuard(raw: string): RegexVerdict {
  const text = raw.normalize("NFKC").replace(INVISIBLE, "").replace(CONTROL, "").trim();
  if (!text) return { ok: false, reason: "empty_after_cleanup", text };
  for (const r of RULES) if (r.re.test(text)) return { ok: false, reason: r.reason, text };
  return { ok: true, text };
}
