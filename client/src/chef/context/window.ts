import { type BaseMessage, ToolMessage } from "@langchain/core/messages";

/**
 * What of the history goes into a model request. Nothing here changes the saved thread: it only shapes one request.
 */

/** The last `max` messages, never starting on a tool result whose call was cut off (the API rejects that request). */
export function recentWindow(messages: BaseMessage[], max: number): BaseMessage[] {
  const recent = messages.slice(-max);
  let i = 0;
  while (i < recent.length && recent[i].type === "tool") i++;
  return recent.slice(i);
}

/** Tool results of this many newest turns are sent whole. */
const FULL_TURNS = 2;
/** Older results longer than this are cut to their head and tail (the tail keeps a closing tag in place). */
const MAX_OLD_RESULT = 1_500;
const HEAD = 1_000;
const TAIL = 300;

/**
 * Old tool results are mostly dead weight (a comparison or a run output from many turns ago), so they are shortened.
 * A loaded skill is never touched: its text is the instructions the tools are used by.
 */
export function trimOldToolResults(messages: BaseMessage[]): BaseMessage[] {
  const turnStarts = messages.flatMap((m, i) => (m.type === "human" ? [i] : []));
  const keepFrom = turnStarts.length > FULL_TURNS ? turnStarts[turnStarts.length - FULL_TURNS] : 0;
  return messages.map((m, i) => {
    if (i >= keepFrom || m.type !== "tool") return m;
    const t = m as ToolMessage;
    if (t.name === "load_skill" || typeof t.content !== "string" || t.content.length <= MAX_OLD_RESULT) return m;
    return new ToolMessage({
      id: t.id,
      name: t.name,
      tool_call_id: t.tool_call_id,
      status: t.status,
      content: `${t.content.slice(0, HEAD)}\n…[older result shortened: call the tool again if you need the rest]…\n${t.content.slice(-TAIL)}`,
    });
  });
}
