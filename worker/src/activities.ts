import { ApplicationFailure } from "@temporalio/activity";
import {
  closePipelineStepCall,
  finishPipelineCall,
  openPipelineStepCall,
  reportStatus,
  type CloseStepResult,
  type OpenStepResult,
  type RunFailure,
  type Status,
} from "./convex";

export { executeAgent } from "./execute";

/** Reports run state to the Convex gateway. Retried by Temporal. */
export async function setRunStatus(runId: string, status: Status, error?: RunFailure): Promise<void> {
  await reportStatus(runId, status, error);
}

/**
 * Opens one pipeline step in Convex (input resolved there, hold moved onto a new run). A busy agent throws a
 * retryable failure, so Temporal waits with backoff instead of failing the pipeline. Safe to repeat: Convex
 * returns the step's existing run.
 */
export async function openPipelineStep(pipelineRunId: string, index: number): Promise<Exclude<OpenStepResult, { kind: "busy" }>> {
  const result = await openPipelineStepCall(pipelineRunId, index);
  if (result.kind === "busy") {
    throw ApplicationFailure.create({ type: "AGENT_BUSY", message: "The agent is busy", nonRetryable: false });
  }
  return result;
}

export async function closePipelineStep(pipelineRunId: string, index: number): Promise<CloseStepResult> {
  return closePipelineStepCall(pipelineRunId, index);
}

export async function finishPipeline(pipelineRunId: string, status: "succeeded" | "failed" | "cancelled", error?: RunFailure): Promise<void> {
  await finishPipelineCall(pipelineRunId, status, error);
}
