"use node";

import { action, internalAction, type ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { Client, Connection, WorkflowExecutionAlreadyStartedError } from "@temporalio/client";

const DEFAULT_TASK_QUEUE = "catelog-agent-runs";
/** Inputs above this go to file storage. Above MAX they are refused. */
const INLINE_INPUT_CHARS = 400_000;
const MAX_INPUT_CHARS = 12_000_000;

let clientPromise: Promise<Client> | undefined;

/** One Temporal Cloud connection per warm action container. Config lives only in Convex env vars. */
function getClient(): Promise<Client> {
  clientPromise ??= (async () => {
    const address = process.env.TEMPORAL_ADDRESS;
    const namespace = process.env.TEMPORAL_NAMESPACE;
    const apiKey = process.env.TEMPORAL_API_KEY;
    if (!address || !namespace || !apiKey) throw new Error("Temporal is not configured");
    const connection = await Connection.connect({ address, tls: true, apiKey });
    return new Client({ connection, namespace });
  })().catch((err) => {
    clientPromise = undefined;
    throw err;
  });
  return clientPromise;
}

/**
 * Starts the universal run workflow. The workflow input is ids only: the worker looks the agent up
 * itself, so the agent's URL never passes through here.
 * workflowId = run-<runId>, so a repeated start for the same run is rejected instead of doubling it.
 */
export const startRunWorkflow = internalAction({
  args: { runId: v.string(), timeoutSeconds: v.number() },
  handler: async (_ctx, { runId, timeoutSeconds }): Promise<{ workflowId: string }> => {
    const client = await getClient();
    const workflowId = `run-${runId}`;
    await client.workflow.start("runAgentWorkflow", {
      taskQueue: process.env.TEMPORAL_TASK_QUEUE ?? DEFAULT_TASK_QUEUE,
      workflowId,
      args: [{ runId, timeoutSeconds }],
      // Agent timeout plus room for status writes and retries
      workflowExecutionTimeout: `${timeoutSeconds + 300} seconds`,
    });
    return { workflowId };
  },
});

/**
 * Step after the input form: queues the run (checks the agent's SDK limits) and starts its workflow.
 * If Temporal can't be reached the run is closed and the payment hold is released.
 */
export const start = action({
  args: {
    runId: v.id("runs"),
    inputJson: v.string(),
    /** Caller's address and region as seen by our Next.js edge (/api/client-info). */
    clientIp: v.optional(v.string()),
    clientRegion: v.optional(v.string()),
  },
  handler: async (ctx, { runId, inputJson, clientIp, clientRegion }): Promise<{ ok: true; heldCredits?: number }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in." });

    if (inputJson.length > MAX_INPUT_CHARS) {
      throw new ConvexError({ code: "PAYLOAD_TOO_LARGE", message: "Your input is too large (limit is about 8 MB)." });
    }
    try {
      const parsed = JSON.parse(inputJson);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    } catch {
      throw new ConvexError({ code: "INVALID_INPUT", message: "Input must be a JSON object." });
    }

    // Uploaded files make the input big: keep it in file storage (deleted when the run ends), not in the run row
    const stored = inputJson.length > INLINE_INPUT_CHARS
      ? await ctx.storage.store(new Blob([inputJson], { type: "application/json" }))
      : undefined;
    const begun = await ctx.runMutation(internal.runs.beginRun, {
      runId,
      userId: identity.subject,
      clientIp: clientIp?.slice(0, 64),
      clientRegion: clientRegion?.slice(0, 64),
      ...(stored
        ? {
            inputStorageId: stored,
            // Short top-level values only: enough to read a tiered option without sending the whole upload
            pricingInputJson: JSON.stringify(
              Object.fromEntries(
                Object.entries(JSON.parse(inputJson) as Record<string, unknown>).filter(
                  ([, v]) => typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 200),
                ),
              ),
            ),
          }
        : { inputJson }),
    });
    if (!begun.ok) {
      if (stored) await ctx.storage.delete(stored).catch(() => {});
      throw new ConvexError({ code: begun.code, message: begun.message });
    }

    try {
      const client = await getClient();
      await client.workflow.start("runAgentWorkflow", {
        taskQueue: process.env.TEMPORAL_TASK_QUEUE ?? DEFAULT_TASK_QUEUE,
        workflowId: `run-${runId}`,
        args: [{ runId, timeoutSeconds: begun.timeoutSeconds }],
        workflowExecutionTimeout: `${begun.timeoutSeconds + 300} seconds`,
      });
    } catch (err) {
      console.error("start: workflow start failed", err);
      const message = "Could not start the run. Nothing was charged.";
      await ctx.runMutation(internal.runs.setStatus, {
        runId,
        status: "failed",
        error: { code: "WORKFLOW_START_FAILED", message },
      });
      throw new ConvexError({ code: "WORKFLOW_START_FAILED", message });
    }
    return { ok: true, heldCredits: begun.heldCredits };
  },
});

// ─── Pipelines ──────────────────────────────────────────────────────

const pipelineStep = v.object({ stepId: v.string(), slug: v.string(), mappingsJson: v.string(), manualJson: v.string() });

/**
 * Run button of the pipeline builder (and later MCP / chef). Holds the whole chain, then starts one parent
 * workflow on the server. From here on nothing depends on the browser: closing the tab doesn't stop the pipeline.
 * workflowId = pipe-<pipelineRunId>: a repeated start (same idempotency key) never runs it twice.
 */
export const startPipeline = action({
  args: {
    name: v.string(),
    pipelineId: v.optional(v.id("pipelines")),
    chatId: v.optional(v.string()),
    steps: v.array(pipelineStep),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args): Promise<{ id: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in." });
    return startChain(ctx, identity.subject, args);
  },
});

/**
 * The chat's Run button: starts a SAVED pipeline as it is stored now. The payload (typed values, defaults) is built
 * here on the server, so the browser can't send a different chain than the one the user and Chef built, and a
 * pipeline with missing fields is refused with the reason. Same hold, workflow and idempotency as `startPipeline`.
 */
export const startSaved = action({
  args: { pipelineId: v.id("pipelines"), chatId: v.optional(v.string()), idempotencyKey: v.string() },
  handler: async (ctx, { pipelineId, chatId, idempotencyKey }): Promise<{ id: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in." });
    const payload = await ctx.runQuery(internal.pipelines.runPayload, { pipelineId, userId: identity.subject });
    if (!payload.ok) throw new ConvexError({ code: payload.code, message: payload.message });
    return startChain(ctx, identity.subject, { name: payload.name, pipelineId, chatId, steps: payload.steps, idempotencyKey });
  },
});

type ChainArgs = {
  name: string;
  pipelineId?: Id<"pipelines">;
  chatId?: string;
  steps: { stepId: string; slug: string; mappingsJson: string; manualJson: string }[];
  idempotencyKey: string;
};

/** Holds the whole chain, then starts one parent workflow. Shared by both Run buttons. */
async function startChain(ctx: ActionCtx, userId: string, args: ChainArgs): Promise<{ id: string }> {
  const admitted = await ctx.runMutation(internal.pipelineRuns.admit, { userId, ...args });
  if (!admitted.ok) throw new ConvexError({ code: admitted.code, message: admitted.message });
  const id = admitted.id as string;
  // Same key seen before: that pipeline was already started (or already closed). Never start it twice.
  if (admitted.existing) return { id };

  try {
    const client = await getClient();
    await client.workflow.start("runPipelineWorkflow", {
      taskQueue: process.env.TEMPORAL_TASK_QUEUE ?? DEFAULT_TASK_QUEUE,
      workflowId: `pipe-${id}`,
      args: [{ pipelineRunId: id, stepCount: admitted.stepCount }],
      workflowExecutionTimeout: `${admitted.timeoutSeconds + 300} seconds`,
    });
  } catch (err) {
    // Same key retried: the workflow is already running, which is what we want
    if (err instanceof WorkflowExecutionAlreadyStartedError) return { id };
    console.error("startPipeline: workflow start failed", err);
    const message = "Could not start the pipeline. Nothing was charged.";
    await ctx.runMutation(internal.pipelineRuns.finish, { id: admitted.id, status: "failed", error: { code: "WORKFLOW_START_FAILED", message } });
    throw new ConvexError({ code: "WORKFLOW_START_FAILED", message });
  }
  return { id };
}

/** Cancels the pipeline's workflow. If it no longer exists, the pipeline is closed here so the hold is released. */
export const cancelPipeline = internalAction({
  args: { id: v.id("pipeline_runs") },
  handler: async (ctx, { id }) => {
    try {
      const client = await getClient();
      await client.workflow.getHandle(`pipe-${id}`).cancel();
    } catch (err) {
      console.error("cancelPipeline: workflow cancel failed, closing directly", err);
      await ctx.runMutation(internal.pipelineRuns.finish, {
        id,
        status: "cancelled",
        error: { code: "CANCELLED", message: "Stopped by you." },
      });
    }
  },
});
