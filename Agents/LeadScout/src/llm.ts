import { ChatGroq } from "@langchain/groq";
import { createLangChainUsageHandler, type AgentUsage } from "catelog";
import { LeadSchema, type Lead, type LeadInput } from "./schema.js";
import { sleep } from "./script.js";

export const MODEL = process.env.GROQ_MODEL ?? "openai/gpt-oss-20b";

let llm: ReturnType<typeof build> | null = null;
function build() {
  const chat = new ChatGroq({ model: MODEL, temperature: 0.9, maxRetries: 1 });
  return chat.withStructuredOutput(LeadSchema, { name: "lead" });
}

/**
 * One prospect from Groq through LangChain, tried up to three times (rate limit, bad JSON). If it still fails the run
 * fails, so the buyer is not charged for leads that no model wrote.
 */
export async function llmLead(input: LeadInput, taken: string[], usage: AgentUsage, signal: AbortSignal): Promise<Lead> {
  const unavailable = (why: string) => Object.assign(new Error(why), { code: "MODEL_UNAVAILABLE", retryable: true });
  if (!process.env.GROQ_API_KEY) throw unavailable("This agent has no Groq key configured.");
  for (let attempt = 1; ; attempt++) {
    try {
      llm ??= build();
      const lead = await llm.invoke(
        [
          [
            "system",
            "You generate DEMO sales leads. Invent a FICTIONAL prospect company and a FICTIONAL contact person. " +
              "Never use a real company or a real person. Keep it plausible for the target market. Reply only via the tool.",
          ],
          [
            "human",
            `Find one prospect that would buy from or partner with: ${input.target}.` +
              (input.market ? ` Market: ${input.market}.` : "") +
              (input.region ? ` Region: ${input.region}.` : "") +
              (taken.length ? ` Do not reuse these companies: ${taken.join(", ")}.` : ""),
          ],
        ],
        { callbacks: [createLangChainUsageHandler(usage)], signal },
      );
      return LeadSchema.parse(lead);
    } catch (e) {
      if (signal.aborted) throw e;
      if (attempt >= 3) throw unavailable(`Groq could not produce a lead: ${e instanceof Error ? e.message : String(e)}`);
      await sleep(attempt * 2000, signal);
    }
  }
}
