import { CancellationScope, executeChild, isCancellation, proxyActivities } from "@temporalio/workflow";
import type * as activities from "./activities";

const { setRunStatus } = proxyActivities<typeof activities>({
  startToCloseTimeout: "60 seconds",
  retry: { initialInterval: "1 second", backoffCoefficient: 2, maximumInterval: "30 seconds", maximumAttempts: 10 },
});

export interface RunAgentInput {
  runId: string;
  timeoutSeconds: number;
}

/**
 * Universal workflow behind every marketplace run, started by the Convex gateway (or as a pipeline step).
 * The input is ids only. The agent's URL and signing key are looked up inside the activity, never in workflow history.
 */
export async function runAgentWorkflow({ runId, timeoutSeconds }: RunAgentInput): Promise<void> {
  // An agent run is never retried automatically: it can cost money and the agent rejects a repeated run id.
  const { executeAgent } = proxyActivities<typeof activities>({
    startToCloseTimeout: `${timeoutSeconds + 120} seconds`,
    heartbeatTimeout: "90 seconds",
    retry: { maximumAttempts: 1 },
  });

  await setRunStatus(runId, "running");
  try {
    await executeAgent(runId);
  } catch (err) {
    // The worker died, lost heartbeat, timed out, or the run was cancelled. Close the run so the hold is released.
    // Non-cancellable: after a cancel this scope is already cancelled and the write would never be sent.
    await CancellationScope.nonCancellable(() =>
      isCancellation(err)
        ? setRunStatus(runId, "cancelled")
        : setRunStatus(runId, "failed", { code: "RUN_INTERRUPTED", message: "The run was interrupted. Nothing was charged." }),
    );
  }
}

// ─── Pipelines ──────────────────────────────────────────────────────

const pipelineActivities = proxyActivities<typeof activities>({
  startToCloseTimeout: "60 seconds",
  // Covers a busy agent (retryable AGENT_BUSY): wait up to 15 minutes with backoff, then give up on the step
  scheduleToCloseTimeout: "15 minutes",
  retry: { initialInterval: "5 seconds", backoffCoefficient: 2, maximumInterval: "60 seconds" },
});

export interface PipelineInput {
  pipelineRunId: string;
  stepCount: number;
}

type Outcome = { status: "succeeded" | "failed" | "cancelled"; error?: { code: string; message: string } };

/**
 * One pipeline run. Steps run one after another; each is a normal run executed by runAgentWorkflow as a child,
 * so it is signed, traced and billed (on its output) exactly like a single run. Only ids pass through here:
 * Convex builds each step's input from the earlier outputs. Stops at the first failure; `finishPipeline` always
 * runs last and releases whatever is still held.
 */
export async function runPipelineWorkflow({ pipelineRunId, stepCount }: PipelineInput): Promise<Outcome> {
  const { openPipelineStep, closePipelineStep, finishPipeline } = pipelineActivities;
  let outcome: Outcome = { status: "succeeded" };
  try {
    for (let i = 0; i < stepCount; i++) {
      let step;
      try {
        step = await openPipelineStep(pipelineRunId, i);
      } catch (err) {
        if (isCancellation(err)) throw err;
        outcome = {
          status: "failed",
          error: { code: "STEP_START_FAILED", message: `Step ${i + 1} could not start (the agent stayed busy or the service was unreachable). Nothing was charged for it.` },
        };
        break;
      }
      if (step.kind === "failed") {
        outcome = { status: "failed", error: { code: step.code, message: step.message } };
        break;
      }
      await executeChild(runAgentWorkflow, {
        workflowId: `run-${step.runId}`,
        args: [{ runId: step.runId, timeoutSeconds: step.timeoutSeconds }],
        workflowExecutionTimeout: `${step.timeoutSeconds + 300} seconds`,
      });
      const closed = await closePipelineStep(pipelineRunId, i);
      if (!closed.ok) {
        outcome = { status: "failed", error: { code: closed.code, message: closed.message } };
        break;
      }
    }
  } catch (err) {
    outcome = isCancellation(err)
      ? { status: "cancelled", error: { code: "CANCELLED", message: "Stopped by you." } }
      : { status: "failed", error: { code: "PIPELINE_INTERRUPTED", message: "The pipeline was interrupted." } };
  }
  await CancellationScope.nonCancellable(() => finishPipeline(pipelineRunId, outcome.status, outcome.error));
  return outcome;
}
