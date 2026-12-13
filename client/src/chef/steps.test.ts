/**
 * Offline: the real agent graph with a fake model that calls a tool several times in one turn, as building a pipeline
 * does. LangGraph's default step limit (25) is used up after three tool rounds.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessageChunk, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { END, MemorySaver, START, StateGraph } from "@langchain/langgraph";
import { ChatOpenAI } from "@langchain/openai";
import { CFG } from "./config";
import { getChefAgent } from "./heavy/agent";
import { ChefGraphState } from "./state";
import { type ChefRequest, chefRequest } from "./tools/context";

process.env.GPT_HEAVY_MODEL ??= "fake";
process.env.OPENAI_API_KEY ??= "fake";

async function turnWith(toolRounds: number, recursionLimit?: number) {
  let n = 0;
  (ChatOpenAI.prototype as unknown as { _streamIterator: unknown })._streamIterator = async function* () {
    n++;
    yield n <= toolRounds
      ? new AIMessageChunk({ content: "", tool_call_chunks: [{ index: 0, id: `c${n}`, name: "load_skill", args: '{"name":"pipeline-creation"}', type: "tool_call_chunk" }] })
      : new AIMessageChunk("done");
  };
  const graph = new StateGraph(ChefGraphState)
    .addNode("heavy", getChefAgent().graph)
    .addEdge(START, "heavy")
    .addEdge("heavy", END)
    .compile({ checkpointer: new MemorySaver() });
  const req = { lastUserText: "x", turn: { step: 0 }, convex: {} } as unknown as ChefRequest;
  return chefRequest.run(req, () =>
    graph.invoke(
      { chatId: "c", userId: "u", messages: [new HumanMessage("go")] },
      { configurable: { thread_id: "steps" }, ...(recursionLimit ? { recursionLimit } : {}) },
    ),
  );
}

test("the default step limit is too small for a pipeline turn", async () => {
  await assert.rejects(turnWith(3), { lc_error_code: "GRAPH_RECURSION_LIMIT" });
});

test("the chef's step limit fits every model call it allows", async () => {
  const out = await turnWith(7, CFG.recursionLimit); // 7 tool rounds + the answer = 8 model calls
  assert.equal(out.messages.filter((m) => m instanceof ToolMessage).length, 7);
  assert.equal(out.messages.at(-1)?.content, "done");
});
