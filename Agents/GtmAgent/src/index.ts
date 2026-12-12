import "dotenv/config";
import { createAgent } from "catelog";
import { GtmInputSchema, GtmOutputSchema } from "./schema.js";
import { NODE_PROGRESS, runGtm } from "./graph.js";

/** Coded error: the Catelog SDK forwards `code` and `retryable` to the buyer. */
const agentError = (code: string, message: string, retryable = false) =>
  Object.assign(new Error(message), { code, retryable });

const agent = createAgent({
  name: "GTM Strategist",
  version: "1.1.0",
  maxTimeoutMinute: 5,
  inputSchema: GtmInputSchema,
  outputSchema: GtmOutputSchema,

  async execute({ input, stream, signal, usage }) {
    if (!process.env.GROQ_API_KEY && !process.env.ANTHROPIC_API_KEY) {
      throw agentError("NOT_CONFIGURED", "This agent has no model key configured.");
    }
    stream.progress(2, "Starting the go-to-market analysis");
    try {
      const output = await runGtm(input, {
        stream,
        usage,
        signal,
        onNode: (node) => {
          const p = NODE_PROGRESS[node];
          if (!p) return;
          stream.activity("node_finished", { node });
          stream.progress(p.percent, p.label);
        },
      });
      stream.progress(100, "Report ready");
      return { output };
    } catch (err) {
      if (signal.aborted) throw err;
      throw agentError("ANALYSIS_FAILED", err instanceof Error ? err.message : "The analysis failed.", true);
    }
  },
});

agent.listen(Number(process.env.PORT) || 3000);
