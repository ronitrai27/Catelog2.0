import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { RunnableConfig } from "@langchain/core/runnables";
import { createLangChainUsageHandler, type AgentStream, type AgentUsage } from "catelog";
import { ask, cheapTier, writerTier } from "./llm.js";
import { DISCLAIMER, type GtmInput, type GtmOutput } from "./schema.js";

const State = Annotation.Root({
  input: Annotation<GtmInput>(),
  plan: Annotation<string>({ reducer: (_a, b) => b, default: () => "" }),
  market: Annotation<string>({ reducer: (_a, b) => b, default: () => "" }),
  competitors: Annotation<string>({ reducer: (_a, b) => b, default: () => "" }),
  icp: Annotation<string>({ reducer: (_a, b) => b, default: () => "" }),
  gtm: Annotation<string>({ reducer: (_a, b) => b, default: () => "" }),
  summary: Annotation<string>({ reducer: (_a, b) => b, default: () => "" }),
  models: Annotation<string[]>({ reducer: (a, b) => [...new Set([...a, ...b])], default: () => [] }),
});

type S = typeof State.State;

const SYSTEM =
  "You are a senior go-to-market strategist. Be concrete and specific. Use short Markdown (headings, bullets), no filler, no preamble. " +
  "You have no web access: say 'estimate' for any number, and never invent named statistics or sources.";

const brief = (i: GtmInput) =>
  [
    `Product: ${i.product}`,
    `Target market: ${i.targetMarket || "not specified"}`,
    `Business model: ${i.businessModel}`,
    `Stage: ${i.stage}`,
    `Monthly GTM budget: ${i.budgetUsd !== undefined ? `$${i.budgetUsd}` : "bootstrapped (near zero)"}`,
  ].join("\n");

const streamOf = (config: RunnableConfig) => config.configurable?.stream as AgentStream | undefined;

async function plan(state: S, config: RunnableConfig): Promise<Partial<S>> {
  const r = await ask(
    () => cheapTier(700),
    SYSTEM,
    `${brief(state.input)}\n\nIn at most 120 words, list the 5 most important questions this go-to-market analysis must answer for this specific product. Number them.`,
    config,
  );
  return { plan: r.text, models: [r.model] };
}

async function market(state: S, config: RunnableConfig): Promise<Partial<S>> {
  const r = await ask(
    () => cheapTier(1400),
    SYSTEM,
    `${brief(state.input)}\n\nKey questions:\n${state.plan}\n\nWrite the MARKET RESEARCH section, max 300 words: market size and growth (estimates), 3 trends, 3 opportunities, 3 risks.`,
    config,
  );
  return { market: r.text, models: [r.model] };
}

async function competitors(state: S, config: RunnableConfig): Promise<Partial<S>> {
  const r = await ask(
    () => cheapTier(1400),
    SYSTEM,
    `${brief(state.input)}\n\nKey questions:\n${state.plan}\n\nWrite the COMPETITOR ANALYSIS section, max 300 words: 4 likely competitors or substitutes (real, well-known ones only), one line each on their strength and weakness, then the 2 gaps this product can exploit.`,
    config,
  );
  return { competitors: r.text, models: [r.model] };
}

async function icp(state: S, config: RunnableConfig): Promise<Partial<S>> {
  const r = await ask(
    () => cheapTier(1200),
    SYSTEM,
    `${brief(state.input)}\n\nMarket research:\n${state.market}\n\nCompetitors:\n${state.competitors}\n\nWrite the ICP AND POSITIONING section, max 250 words: the ideal customer profile (role, company size, trigger event, pain), a one-sentence value proposition, and 3 messaging pillars.`,
    config,
  );
  return { icp: r.text, models: [r.model] };
}

async function gtmPlan(state: S, config: RunnableConfig): Promise<Partial<S>> {
  const r = await ask(
    () => cheapTier(1500),
    SYSTEM,
    `${brief(state.input)}\n\nICP and positioning:\n${state.icp}\n\nCompetitors:\n${state.competitors}\n\nWrite the GTM PLAN section, max 350 words: the top 3 channels with why, pricing guidance, and a 30/60/90-day plan with 3 bullets each. Fit the budget.`,
    config,
  );
  return { gtm: r.text, models: [r.model] };
}

/** Final step on Haiku: the executive summary, streamed token by token to the buyer. */
async function writer(state: S, config: RunnableConfig): Promise<Partial<S>> {
  const stream = streamOf(config);
  stream?.delta("## Executive summary\n");
  const r = await ask(
    () => writerTier(500),
    SYSTEM,
    `${brief(state.input)}\n\nMarket:\n${state.market}\n\nCompetitors:\n${state.competitors}\n\nICP:\n${state.icp}\n\nPlan:\n${state.gtm}\n\nWrite an executive summary of 3 to 4 sentences for a founder. State the main opportunity, the sharpest positioning angle and the first move to make. Plain text, no headings.`,
    config,
    (chunk) => stream?.delta(chunk),
  );
  return { summary: r.text, models: [r.model] };
}

export const graph = new StateGraph(State)
  // Node names must differ from state keys (plan, market, ...), hence the "Step" suffix.
  .addNode("planStep", plan)
  .addNode("marketStep", market)
  .addNode("competitorsStep", competitors)
  .addNode("icpStep", icp)
  .addNode("gtmStep", gtmPlan)
  .addNode("writerStep", writer)
  .addEdge(START, "planStep")
  .addEdge("planStep", "marketStep")
  .addEdge("planStep", "competitorsStep")
  .addEdge(["marketStep", "competitorsStep"], "icpStep")
  .addEdge("icpStep", "gtmStep")
  .addEdge("gtmStep", "writerStep")
  .addEdge("writerStep", END)
  .compile();

/** Progress shown when each node finishes. Never goes backwards. */
export const NODE_PROGRESS: Record<string, { percent: number; label: string }> = {
  planStep: { percent: 10, label: "Planned the analysis" },
  marketStep: { percent: 35, label: "Market research done" },
  competitorsStep: { percent: 40, label: "Competitor analysis done" },
  icpStep: { percent: 60, label: "Customer profile and positioning done" },
  gtmStep: { percent: 80, label: "Go-to-market plan done" },
  writerStep: { percent: 95, label: "Executive summary written" },
};

export function assemble(state: S): GtmOutput {
  const report = [
    `# Go-to-market report`,
    `## Executive summary\n${state.summary}`,
    `## Market research\n${state.market}`,
    `## Competitor analysis\n${state.competitors}`,
    `## ICP and positioning\n${state.icp}`,
    `## GTM plan\n${state.gtm}`,
    `---\n_${DISCLAIMER}_`,
  ].join("\n\n");
  return {
    summary: state.summary,
    marketResearch: state.market,
    competitorAnalysis: state.competitors,
    icpAndPositioning: state.icp,
    gtmPlan: state.gtm,
    report,
    modelsUsed: state.models,
    disclaimer: DISCLAIMER,
  };
}

/** Runs the whole graph, reporting each finished node through `onNode`. */
export async function runGtm(
  input: GtmInput,
  opts: { stream?: AgentStream; usage?: AgentUsage; signal?: AbortSignal; onNode?: (node: string) => void },
): Promise<GtmOutput> {
  let state: Partial<S> = {};
  const updates = await graph.stream(
    { input },
    {
      streamMode: "updates",
      signal: opts.signal,
      configurable: { stream: opts.stream },
      callbacks: opts.usage ? [createLangChainUsageHandler(opts.usage)] : undefined,
    },
  );
  for await (const update of updates) {
    for (const [node, patch] of Object.entries(update as Record<string, Partial<S>>)) {
      state = { ...state, ...patch, models: [...new Set([...(state.models ?? []), ...(patch.models ?? [])])] };
      opts.onNode?.(node);
    }
  }
  return assemble({ input, plan: "", market: "", competitors: "", icp: "", gtm: "", summary: "", models: [], ...state } as S);
}
