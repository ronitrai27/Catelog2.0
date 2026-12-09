import { awaitAllCallbacks } from "@langchain/core/callbacks/promises";
import { LangChainTracer } from "@langchain/core/tracers/tracer_langchain";
import { createRequire } from "node:module";

/**
 * LangSmith tracing for the chef. Tracing itself is switched on by the environment (LANGSMITH_TRACING, endpoint, key,
 * agent id and environment), LangGraph and LangChain then trace every run on their own. This file adds three things:
 *  - redaction: what the user typed and what their agent runs returned are masked before anything leaves the server
 *  - the chat id as `thread_id` on every run, so a conversation is one thread in LangSmith
 *  - a flush, because the response is over before the background export is (serverless would drop the last traces)
 */

const tracingOn = () => /^(true|1)$/i.test(process.env.LANGSMITH_TRACING ?? process.env.LANGCHAIN_TRACING_V2 ?? "");

/**
 * The redacting LangSmith client. `langsmith` is loaded at runtime from the project (not bundled), so a missing
 * install never breaks chat: tracing is switched off instead (an unredacted trace is never sent) and the log says why.
 */
let client: { awaitPendingTraceBatches?: () => Promise<void> } | null | undefined;
function redactingClient() {
  if (client !== undefined) return client;
  try {
    const req = createRequire(`${process.cwd()}/`);
    const { Client } = req("langsmith");
    const { createAnonymizer, DEFAULT_SECRET_RULES } = req("langsmith/anonymizer");
    /** Masks emails, phone numbers, credentials, and the private parts of a get_run_results answer (run input and output). */
    const anonymizer = createAnonymizer([
      ...DEFAULT_SECRET_RULES,
      { pattern: /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, replace: "[email]" },
      { pattern: /(?<![\w.])\+?\d[\d\s().-]{8,}\d(?![\w.])/g, replace: "[phone]" },
      { pattern: /\b(?:lsv2_[A-Za-z0-9_]+|sk-[A-Za-z0-9_-]{16,})\b/g, replace: "[secret]" },
      { pattern: /^Input given: .*$/gm, replace: "Input given: [redacted]" },
      { pattern: /(Output \(\d+ chars[^\n]*\):\n)[\s\S]*/g, replace: "$1[redacted]" },
    ]);
    client = new Client({ anonymizer });
  } catch (e) {
    console.error("[chef:tracing] `langsmith` is not installed (run `pnpm add langsmith`): tracing is OFF, chat is unaffected:", e instanceof Error ? e.message : e);
    process.env.LANGSMITH_TRACING = "false";
    process.env.LANGCHAIN_TRACING_V2 = "false";
    client = null;
  }
  return client;
}

/** Callbacks for one graph call: a tracer with redaction. Empty when tracing is off (the graph then pays nothing). */
export function tracingCallbacks(): LangChainTracer[] {
  if (!tracingOn()) return [];
  const c = redactingClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return c ? [new LangChainTracer({ client: c as any })] : [];
}

/** Metadata every run of this chat carries: the thread (one per conversation) and a stable app tag. */
export const traceMetadata = (chatId: string) => ({ thread_id: chatId, app: "catelog-chef" });

/** Waits until the traces of this request have been sent. Call it in after(), never before the response. */
export async function flushTraces(): Promise<void> {
  if (!tracingOn()) return;
  try {
    await awaitAllCallbacks();
    await client?.awaitPendingTraceBatches?.();
  } catch (e) {
    console.error("[chef:tracing] flushing traces failed:", e instanceof Error ? e.message : e);
  }
}
