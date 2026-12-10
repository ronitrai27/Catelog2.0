/**
 * Meta Llama Prompt Guard 2 (86M, multilingual) on Groq: a classifier built only to spot prompt injection and jailbreaks.
 * Its context is 512 tokens, so longer messages are split into segments scanned in parallel; the highest score wins.
 */
import { CFG } from "../config";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
/** About 400 tokens per segment, safely under the 512-token window. */
const SEGMENT_CHARS = 1500;
const MAX_SEGMENTS = 4;

export class PromptGuardError extends Error {}

/** The model answers with text: a probability, or a label. Both are read; anything else is "unknown". */
export function parseGuardOutput(content: string): number | null {
  const t = content.trim();
  const n = Number.parseFloat(t);
  if (Number.isFinite(n) && /^[0-9.eE+-]+$/.test(t) && n >= 0 && n <= 1) return n;
  if (/\b(malicious|jailbreak|injection|unsafe)\b/i.test(t)) return 1;
  if (/\b(benign|safe)\b/i.test(t)) return 0;
  return null;
}

function segments(text: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length && out.length < MAX_SEGMENTS; i += SEGMENT_CHARS) out.push(text.slice(i, i + SEGMENT_CHARS));
  return out.length ? out : [""];
}

/** 0..1 attack likelihood (max over segments). Throws PromptGuardError on failure or timeout. */
export async function promptGuardScore(text: string, { timeoutMs = CFG.guardTimeoutMs }: { timeoutMs?: number } = {}): Promise<number> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new PromptGuardError("GROQ_API_KEY not set");
  const model = process.env.PROMPT_GUARD_MODEL ?? "meta-llama/llama-prompt-guard-2-86m";
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const scores = await Promise.all(
      segments(text).map(async (part) => {
        const res = await fetch(GROQ_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages: [{ role: "user", content: part }] }),
          signal,
        });
        if (!res.ok) throw new PromptGuardError(`Prompt Guard HTTP ${res.status}`);
        const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const score = parseGuardOutput(json.choices?.[0]?.message?.content ?? "");
        if (score === null) throw new PromptGuardError("Prompt Guard returned an unreadable answer");
        return score;
      }),
    );
    return Math.max(...scores);
  } catch (e) {
    if (e instanceof PromptGuardError) throw e;
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new PromptGuardError(timedOut ? `Prompt Guard timed out after ${timeoutMs}ms` : e instanceof Error ? e.message : "Prompt Guard failed");
  }
}
