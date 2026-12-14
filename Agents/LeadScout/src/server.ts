import "dotenv/config";
import { createAgent } from "catelog";
import { runLeadScout } from "./agent.js";
import { InputSchema, OutputSchema, type LeadInput, type LeadOutput } from "./schema.js";

const agent = createAgent<LeadInput, LeadOutput>({
  id: "lead-scout",
  name: "Lead Scout",
  version: "1.0.0",
  inputSchema: InputSchema,
  outputSchema: OutputSchema,
  // At most 20 leads x 30 s = 10 min, with room for slow model calls
  maxTimeoutMinute: 20,
  limits: { maxConcurrent: Number(process.env.MAX_CONCURRENT ?? 5), trustProxy: process.env.TRUST_PROXY === "true" },

  async execute({ input, stream, signal, usage, log, metric }) {
    log.info("Lead Scout started", { target: input.target, count: input.count });
    metric.count("runs");
    const output = await runLeadScout(input, { stream, usage, signal });
    log.info("Lead Scout done", { delivered: output.delivered });
    return { output };
  },
});

agent.listen(Number(process.env.PORT ?? 5000));
