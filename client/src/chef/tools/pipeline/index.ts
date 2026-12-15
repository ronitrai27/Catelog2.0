import { tool } from "@langchain/core/tools";
import { PipelineFindArgs, pipelineFindAgents } from "./find";
import { PipelineEditArgs, PipelineSetInputsArgs, pipelineEdit, pipelineSetInputs } from "./edit";
import { PipelineResultsArgs, PipelineRunArgs, PipelineStopArgs, pipelineResults, pipelineRun, pipelineStop } from "./run";
import type { PipeResult } from "./shared";

export type { PipeResult, PickStep, PickAgent } from "./shared";

/**
 * The pipeline-creation skill's tools. Declared here (name, description, schema); bound to the model only once that
 * skill is loaded, and executed through ChefToolRuntime like every Chef tool (timeout, retry, progress events).
 */
const text = (r: PipeResult) => r.text;

export const PIPELINE_TOOL_LIST = [
  tool(async (a) => text(await pipelineFindAgents(a)), {
    name: "pipeline_find_agents",
    description:
      "Search one hosted agent per pipeline stage, all stages in ONE call, in run order. Each stage is ranked by how well its agents do that job; an agent taken for an earlier stage is not offered again. " +
      "The user sees a picker with one section per stage and confirms one agent per stage. Self-hosted agents never appear (they can't run in a pipeline).",
    schema: PipelineFindArgs,
  }),
  tool(async (a) => text(await pipelineEdit(a)), {
    name: "pipeline_edit",
    description:
      "Change the chat's pipeline: add / remove / move / replace steps and rename it, several ops in one call, all-or-nothing. Creates the pipeline on the first add. " +
      "New steps are connected to earlier outputs automatically. Returns the steps, what each gets from earlier steps, and the fields still missing.",
    schema: PipelineEditArgs,
  }),
  tool(async (a) => text(await pipelineSetInputs(a)), {
    name: "pipeline_set_inputs",
    description:
      "Fill pipeline input fields, required and optional, from what the user said, several steps in one call. Values are checked against each agent's input schema. Returns what is still missing.",
    schema: PipelineSetInputsArgs,
  }),
  tool(async (a) => text(await pipelineRun(a)), {
    name: "pipeline_run",
    description:
      "Show the Run button (with the maximum credits) on the pipeline card once nothing is missing. It does NOT start the pipeline: only the user's click does, and that holds the credits.",
    schema: PipelineRunArgs,
  }),
  tool(async (a) => text(await pipelineStop(a)), {
    name: "pipeline_stop",
    description: "Stop this chat's running pipeline. The current step is cancelled and unused held credits are released.",
    schema: PipelineStopArgs,
  }),
  tool(async (a) => text(await pipelineResults(a)), {
    name: "pipeline_results",
    description: "Read the newest run of this chat's pipeline: per-step status, credits, time and output (clipped), to report progress or summarise results.",
    schema: PipelineResultsArgs,
  }),
];

/** By name, for ChefToolRuntime. */
export const PIPELINE_RUNNERS: Record<string, (args: unknown) => Promise<PipeResult>> = {
  pipeline_find_agents: pipelineFindAgents,
  pipeline_edit: pipelineEdit,
  pipeline_set_inputs: pipelineSetInputs,
  pipeline_run: pipelineRun,
  pipeline_stop: pipelineStop,
  pipeline_results: pipelineResults,
};
