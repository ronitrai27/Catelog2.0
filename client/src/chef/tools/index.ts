import { tool } from "@langchain/core/tools";
import { FindAgentsArgs, findAgents, type FindAgentsResult } from "./find-agents";
import { FindSkillsArgs, findSkills, type FindSkillsResult } from "./find-skills";
import { GetAgentDetailsArgs, getAgentDetails } from "./get-agent-details";
import { ProposeRunArgs, proposeRun, type Proposal } from "./propose-run";
import { GetRunResultsArgs, getRunResults } from "./get-run-results";
import { ListMyRunsArgs, listMyRuns, type MyRun } from "./list-my-runs";
import { isTransientResult } from "./transient";
import { LoadSkillArgs, loadSkill } from "./load-skill";
import { PIPELINE_RUNNERS, PIPELINE_TOOL_LIST, type PickStep } from "./pipeline";
import { CFG } from "../config";

/**
 * Declared to the model (name, description, schema). The agent's ChefToolRuntime middleware executes them through
 * `runTool`, so it can time them out, retry once and stream their progress.
 */
export const findAgentsTool = tool(async (args) => (await findAgents(args)).text, {
  name: "find_agents",
  description:
    "Find agents in the Catelog marketplace. Use mode \"task\" with the user's task: it returns only the agents whose description and tags " +
    "say they are built for that task, best fit first (ties broken by reviews, reliability and speed); it may return just one. " +
    "Use mode \"top\" when the user asks for the best, top or most popular agents (\"best agents\", \"top research agents\"): ranked by rating, within the topic if one is named. " +
    "Use mode \"name\" only when the user gives a specific agent name, even approximately (\"Nova research\"): it returns the exact match and similarly named agents. A described job like \"an agent for my report\" is a task, not a name. " +
    "The user sees the result as selectable cards, so do not repeat the list. Never invent agent names: only agents this tool returns exist.",
  schema: FindAgentsArgs,
});

export const findSkillsTool = tool(async (args) => (await findSkills(args)).text, {
  name: "find_skills",
  description:
    "Find skills in the Catelog marketplace: free SKILL.md packages (instructions + scripts) the user installs in their own agent, e.g. a video editing or motion graphics skill. " +
    "Use it when the user asks for a skill, not an agent. Skills are not run or hosted by Catelog. The user sees the result as cards, so do not repeat the list. Never invent skill names.",
  schema: FindSkillsArgs,
});

export const getAgentDetailsTool = tool(async (args) => (await getAgentDetails(args)).text, {
  name: "get_agent_details",
  description:
    "Get the full details of 1 to 3 agents by name: description, capabilities, tags, models, price, input and output schema, " +
    "run stats, rating with star breakdown, and the newest reviews. Use it when the user asks about an agent (details, how it works, " +
    "what it needs as input, reviews, stats) or wants to compare agents. Pass names exactly as the user or find_agents gave them. " +
    "Present the result as a markdown table.",
  schema: GetAgentDetailsArgs,
});

export const proposeRunTool = tool(async (args) => (await proposeRun(args)).text, {
  name: "propose_run",
  description:
    "Ask the user to approve running 1 or 2 agents. It does NOT run anything: it shows an approval card with each agent's logo, " +
    "the credits that will be held (highest tier for tiered pricing) and the wallet balance, then waits for the user to approve or deny. " +
    "On approval the credits are held and the card shows the agent's input form; Run sends it to the marketplace, which runs it in the background. " +
    "Call it when the user asks to run, use or start an agent they named or picked. Two agents run side by side, independently. " +
    "Never call it for an agent the user has not chosen. Do not describe the card in text.",
  schema: ProposeRunArgs,
});

export const listMyRunsTool = tool(async (args) => (await listMyRuns(args)).text, {
  name: "list_my_runs",
  description:
    "Show the user's own past and current agent runs as a table (agent, status, date, duration, cost) with a button to open each output in the side sheet. " +
    "Call it when the user asks about their runs, history, recent work or a past output (\"my runs\", \"what did I run\", \"show failed runs\"). " +
    "The table is shown by the UI: do not repeat it.",
  schema: ListMyRunsArgs,
});

export const getRunResultsTool = tool(async (args) => (await getRunResults(args)).text, {
  name: "get_run_results",
  description:
    "Read one finished run: status, time taken, credits, the input given and its output (truncated to the first 3000 characters). " +
    "Call it when the user asks what a run produced, to summarize or explain its output, or how it went in detail. " +
    "With no run id it reads the user's newest finished run (so for \"my latest run\" just omit runId); pass a run id only when the run note gives one.",
  schema: GetRunResultsArgs,
});

export const CHEF_TOOLS = [findAgentsTool, findSkillsTool, getAgentDetailsTool, proposeRunTool, listMyRunsTool, getRunResultsTool];

export const loadSkillTool = tool(async (args) => (await loadSkill(args)).text, {
  name: "load_skill",
  description:
    "Load one of your skills (listed in your instructions under Skills): returns its step-by-step instructions and unlocks its tools for the rest of the conversation. " +
    "Call it FIRST when the user's request matches a skill's description.",
  schema: LoadSkillArgs,
});

/**
 * Everything the agent is built with. Chef's six tools and load_skill are always bound; a skill's own tools
 * (pipeline_*) are bound only once that skill is loaded (see chef/skills).
 */
export const ALL_TOOLS = [...CHEF_TOOLS, loadSkillTool, ...PIPELINE_TOOL_LIST];

/** How long each tool may take per attempt, and how many retries it gets (timeouts and temporary errors only). */
// Limits come from the environment (CHEF_TOOL_TIMEOUT_MS, CHEF_TOOL_RETRIES); override one tool here only if it must differ.
const DEFAULT_POLICY = { timeoutMs: CFG.toolTimeoutMs, retries: CFG.toolRetries };
export const TOOL_POLICY: Record<string, { timeoutMs: number; retries: number }> = {
  find_agents: DEFAULT_POLICY, // embedding + vector search
  find_skills: DEFAULT_POLICY,
  get_agent_details: DEFAULT_POLICY,
  list_my_runs: DEFAULT_POLICY,
  get_run_results: DEFAULT_POLICY,
  // same proposal id on the retry, so a slow first attempt can't create a second card
  propose_run: DEFAULT_POLICY,
  load_skill: { timeoutMs: CFG.toolTimeoutMs, retries: 0 }, // a file read: nothing temporary to retry
  pipeline_find_agents: DEFAULT_POLICY, // one search per stage, in parallel, plus one fit query per stage
  // NOT retried: an "add" retried after a timeout that had in fact been saved would add the step twice
  // Longer: after saving it may ask a model to connect what the rules could not (two models, 8s at worst)
  pipeline_edit: { timeoutMs: CFG.toolTimeoutMs + 10_000, retries: 0 },
  pipeline_set_inputs: DEFAULT_POLICY, // setting the same values again is harmless
  pipeline_run: DEFAULT_POLICY, // reads only: starts nothing
  pipeline_stop: DEFAULT_POLICY, // cancelling twice is harmless
  pipeline_results: DEFAULT_POLICY,
};

export type ToolRun = {
  ok: boolean;
  /** Text handed back to the model. */
  text: string;
  /** A temporary failure (network, database): worth one retry. Logical failures ("no match") are not. */
  transient?: boolean;
  /** Present for list_my_runs, so the UI can render the runs table. */
  runs?: MyRun[];
  /** Present for find_agents, so the UI can render the picker. */
  agents?: FindAgentsResult;
  /** Present for find_skills, so the UI can render the skill cards. */
  skills?: FindSkillsResult;
  /** Present for a successful propose_run: the graph pauses for the human's answer. */
  proposal?: Proposal;
  /** load_skill: the skill now loaded (the runtime records it and binds its tools). */
  skill?: string;
  /** pipeline_find_agents: one picker section per stage. */
  pick?: PickStep[];
  /** Pipeline tools: the pipeline card to show or refresh. */
  card?: { pipelineId: string; runReady?: boolean };
};

/** Tools mark a temporary failure (network, database) with asTransient(); nothing is guessed from the wording. */
const isTransient = (r: { ok: boolean; text: string }) => !r.ok && isTransientResult(r);

/** Run one tool call by name. Unknown tools and bad arguments come back as text, never as exceptions. */
export async function runTool(name: string, args: unknown, opts: { proposalId?: string } = {}): Promise<ToolRun> {
  const r = await runToolInner(name, args, opts);
  // the real reason of every failure goes to the server log (the user and the model only see a plain sentence)
  if (!r.ok) console.error(`[chef:tool] ${name} returned a failure${r.transient ? " (temporary)" : ""}: ${r.text.slice(0, 300)}`);
  return r;
}

async function runToolInner(name: string, args: unknown, opts: { proposalId?: string }): Promise<ToolRun> {
  if (name === "find_agents") {
    const r = await findAgents(args);
    return { ok: r.ok, text: r.text, agents: r, transient: isTransient(r) };
  }
  if (name === "find_skills") {
    const r = await findSkills(args);
    return { ok: r.ok, text: r.text, skills: r, transient: isTransient(r) };
  }
  if (name === "get_agent_details") {
    const r = await getAgentDetails(args);
    return { ok: r.ok, text: r.text, transient: isTransient(r) };
  }
  if (name === "propose_run") {
    const r = await proposeRun(args, opts.proposalId);
    return { ok: r.ok, text: r.text, proposal: r.proposal, transient: isTransient(r) };
  }
  if (name === "get_run_results") {
    const r = await getRunResults(args);
    return { ok: r.ok, text: r.text, transient: isTransient(r) };
  }
  if (name === "load_skill") {
    const r = await loadSkill(args);
    return { ok: r.ok, text: r.text, skill: r.skill };
  }
  const pipe = PIPELINE_RUNNERS[name];
  if (pipe) {
    const r = await pipe(args);
    return { ok: r.ok, text: r.text, pick: r.pick, card: r.card, transient: isTransient(r) };
  }
  if (name === "list_my_runs") {
    const r = await listMyRuns(args);
    return { ok: r.ok, text: r.text, runs: r.runs, transient: isTransient(r) };
  }
  return {
    ok: false,
    text: `There is no tool called "${name}". The tools are ${ALL_TOOLS.map((t) => t.name).join(", ")}.`,
  };
}
