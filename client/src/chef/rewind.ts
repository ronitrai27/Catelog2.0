import { type BaseMessage, RemoveMessage } from "@langchain/core/messages";
import type { ChefGraph } from "./graph";

type Values = { messages?: BaseMessage[]; summary?: string };
type Config = { configurable: { thread_id: string } };

/**
 * Rewinds a chat whose earlier steps the daily cleanup already removed (cleanup.ts): there is no older checkpoint to
 * go back to, so the message and everything after it are taken out of the newest one. Returns false when nothing
 * would be left, and the caller starts the thread over.
 */
export async function dropFrom(graph: ChefGraph, config: Config, values: Values, messageId: string): Promise<boolean> {
  const messages = values.messages ?? [];
  const at = messages.findIndex((m) => m.id === messageId);
  if (at === -1 || (at === 0 && !values.summary)) return false;
  const removed = messages.slice(at).filter((m) => m.id);
  await graph.updateState(config, { proposal: null, messages: removed.map((m) => new RemoveMessage({ id: m.id as string })) }, "hitl");
  return true;
}
