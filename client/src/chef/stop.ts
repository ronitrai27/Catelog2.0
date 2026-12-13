import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChefGraph } from "./graph";
import type { Mode } from "./mode";
import type { ShownAgents } from "./state";

/**
 * The user pressed Stop, or the turn failed. The agent runs as a subgraph, and a subgraph's work reaches the thread only when it finishes,
 * so without this the thread would hold the user's message and nothing else: not the answer they partly read, and
 * not the pipeline the turn had already saved.
 */

export const STOPPED_NOTE = "(Stopped by the user before I finished.)";
export const FAILED_NOTE = "(I hit a problem before I finished.)";

export type StoppedTurn = {
  /** The user message of the stopped turn. */
  messageId: string;
  /** Answer text already shown to the user. */
  partial: string;
  /** What Chef should remember about how the turn ended; "" when the answer was complete. */
  note?: string;
  pipelineId?: string | null;
  skills?: string[];
  mode?: Mode;
  shownAgents?: ShownAgents;
};

type Values = { messages?: BaseMessage[]; pipelineId?: string | null; mode?: Mode };

/** Writes what the stopped turn did into the thread. Returns false when there was nothing to remember. */
export async function saveStoppedTurn(graph: ChefGraph, config: { configurable: { thread_id: string } }, turn: StoppedTurn): Promise<boolean> {
  const values = (await graph.getState(config)).values as Values;
  const messages = values.messages ?? [];
  const at = messages.findIndex((m) => m.id === turn.messageId);
  if (at === -1) return false; // stopped before the message entered the thread

  const update: Record<string, unknown> = {};
  if (turn.pipelineId && turn.pipelineId !== values.pipelineId) update.pipelineId = turn.pipelineId;
  if (turn.skills) update.skills = turn.skills;
  if (turn.mode && turn.mode !== values.mode) update.mode = turn.mode;
  if (turn.shownAgents) update.shownAgents = turn.shownAgents;

  const text = turn.partial.trim();
  if (!text && Object.keys(update).length === 0) return false;

  // the answer may already be in the thread (Stop arrived as the turn ended): never add a second one
  const answered = messages.slice(at + 1).some((m) => m.type === "ai" && !(m as AIMessage).tool_calls?.length);
  const content = [text, turn.note ?? STOPPED_NOTE].filter(Boolean).join("\n\n");
  if (!answered && content) update.messages = [new AIMessage(content)];
  // "hitl" leads to END, so the thread is left with nothing to run
  await graph.updateState(config, update, "hitl");
  return true;
}
