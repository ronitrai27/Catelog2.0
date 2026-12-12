import { ChatAnthropic } from "@langchain/anthropic";
import { ChatGroq } from "@langchain/groq";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { RunnableConfig } from "@langchain/core/runnables";
import type { BaseMessage } from "@langchain/core/messages";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";

const GROQ_MODEL = () => process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const HAIKU_MODEL = () => process.env.ANTHROPIC_MODEL || "claude-haiku-5-5";

export class LlmConfigError extends Error {
  readonly code = "LLM_NOT_CONFIGURED";
}

export interface Tier {
  /** Model name, used to log which tier answered. */
  name: string;
  model: BaseChatModel;
}

function haiku(maxTokens: number): Tier {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new LlmConfigError("ANTHROPIC_API_KEY is not set, and Groq is unavailable.");
  }
  return {
    name: HAIKU_MODEL(),
    model: new ChatAnthropic({ model: HAIKU_MODEL(), maxTokens }),
  };
}

function groq(maxTokens: number): Tier {
  return {
    name: GROQ_MODEL(),
    model: new ChatGroq({
      model: GROQ_MODEL(),
      maxTokens,
      temperature: 0.3,
      // gpt-oss is a reasoning model: keep thinking short so the answer fits the token cap.
      reasoningEffort: "low",
    }),
  };
}

/** Cheap tier (Groq) when a key is set, otherwise Haiku. */
export function cheapTier(maxTokens = 1400): Tier {
  return process.env.GROQ_API_KEY ? groq(maxTokens) : haiku(maxTokens);
}

/** Writer tier: always Haiku, falls back to Groq if no Anthropic key. */
export function writerTier(maxTokens = 1600): Tier {
  return process.env.ANTHROPIC_API_KEY ? haiku(maxTokens) : groq(maxTokens);
}

export const textOf = (m: BaseMessage | { content: unknown }): string => {
  const c = m.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) {
    return c
      .map((p) => (typeof p === "string" ? p : (p as { type?: string; text?: string }).type === "text" ? ((p as { text?: string }).text ?? "") : ""))
      .join("");
  }
  return "";
};

export interface AskResult {
  text: string;
  model: string;
}

/**
 * One LLM call on the given tier. If the cheap tier fails (Groq free-tier rate limits are common) and an
 * Anthropic key exists, the same prompt is retried once on Haiku.
 */
export async function ask(
  tier: () => Tier,
  system: string,
  user: string,
  config?: RunnableConfig,
  onToken?: (chunk: string) => void,
): Promise<AskResult> {
  const signal = config?.signal;
  const callOpts = { signal, callbacks: config?.callbacks };
  const run = async (t: Tier): Promise<AskResult> => {
    const messages = [new SystemMessage(system), new HumanMessage(user)];
    if (onToken) {
      let text = "";
      for await (const chunk of await t.model.stream(messages, callOpts)) {
        const piece = textOf(chunk);
        if (piece) {
          text += piece;
          onToken(piece);
        }
      }
      return { text: text.trim(), model: t.name };
    }
    const res = await t.model.invoke(messages, callOpts);
    return { text: textOf(res).trim(), model: t.name };
  };

  const primary = tier();
  try {
    const out = await run(primary);
    if (!out.text) throw new Error("Empty model response");
    return out;
  } catch (err) {
    if (signal?.aborted) throw err;
    if (primary.name !== HAIKU_MODEL() && process.env.ANTHROPIC_API_KEY) {
      return run(haiku(1600));
    }
    throw err;
  }
}
