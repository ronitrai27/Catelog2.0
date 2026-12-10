/**
 * runPipelineWorkflow against Temporal's time-skipping test server, with the Convex calls mocked.
 * Run: npx tsx --test test/pipeline.test.ts   (needs @temporalio/testing, a dev dependency)
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import { ApplicationFailure, Context } from "@temporalio/activity";

let env: TestWorkflowEnvironment;
before(async () => {
  env = await TestWorkflowEnvironment.createTimeSkipping();
});
after(async () => {
  await env?.teardown();
});

type Calls = { opened: number[]; executed: string[]; status: Array<[string, string]>; finished: Array<[string, string?]> };

function fakeActivities(o: { failCloseAt?: number; busyTimes?: number; hangAt?: string; openFailAt?: number }) {
  const calls: Calls = { opened: [], executed: [], status: [], finished: [] };
  let busy = o.busyTimes ?? 0;
  return {
    calls,
    activities: {
      async openPipelineStep(_id: string, i: number) {
        if (busy-- > 0) throw ApplicationFailure.create({ type: "AGENT_BUSY", message: "busy" });
        calls.opened.push(i);
        if (o.openFailAt === i) return { kind: "failed" as const, code: "MAPPING_FAILED", message: "no field" };
        return { kind: "started" as const, runId: `r${i}`, timeoutSeconds: 60 };
      },
      async closePipelineStep(_id: string, i: number) {
        return o.failCloseAt === i ? { ok: false as const, code: "AGENT_ERROR", message: "boom" } : { ok: true as const };
      },
      async finishPipeline(_id: string, status: string, error?: { code: string }) {
        calls.finished.push([status, error?.code]);
      },
      async setRunStatus(runId: string, status: string) {
        calls.status.push([runId, status]);
      },
      async executeAgent(runId: string) {
        calls.executed.push(runId);
        if (o.hangAt === runId) {
          // A long agent run that heartbeats, like the real activity, until it is cancelled
          for (;;) {
            Context.current().heartbeat();
            await Context.current().sleep(1000);
          }
        }
      },
    },
  };
}

async function runWith(o: Parameters<typeof fakeActivities>[0], stepCount: number, cancelAfterMs?: number) {
  const { calls, activities } = fakeActivities(o);
  const taskQueue = `tq-${Math.random()}`;
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowsPath: path.resolve(__dirname, "../src/workflows.ts"),
    activities,
  });
  await worker.runUntil(async () => {
    const handle = await env.client.workflow.start("runPipelineWorkflow", {
      taskQueue,
      workflowId: `pipe-${Math.random()}`,
      args: [{ pipelineRunId: "p1", stepCount }],
    });
    if (cancelAfterMs) {
      await new Promise((r) => setTimeout(r, cancelAfterMs));
      await handle.cancel();
    }
    await handle.result();
  });
  return calls;
}

test("all steps run in order, each as a child run, then the pipeline finishes", async () => {
  const c = await runWith({}, 3);
  assert.deepEqual(c.opened, [0, 1, 2]);
  assert.deepEqual(c.executed, ["r0", "r1", "r2"]);
  assert.deepEqual(c.finished, [["succeeded", undefined]]);
});

test("a failed step stops the pipeline and later steps never open", async () => {
  const c = await runWith({ failCloseAt: 1 }, 3);
  assert.deepEqual(c.opened, [0, 1]);
  assert.deepEqual(c.finished, [["failed", "AGENT_ERROR"]]);
});

test("a step whose input can't be built fails before running", async () => {
  const c = await runWith({ openFailAt: 1 }, 2);
  assert.deepEqual(c.executed, ["r0"]);
  assert.deepEqual(c.finished, [["failed", "MAPPING_FAILED"]]);
});

test("a busy agent is retried, not failed", async () => {
  const c = await runWith({ busyTimes: 2 }, 1);
  assert.deepEqual(c.executed, ["r0"]);
  assert.deepEqual(c.finished, [["succeeded", undefined]]);
});

test("cancel stops the running step, closes its run and the pipeline", async () => {
  const c = await runWith({ hangAt: "r0" }, 2, 3000);
  assert.deepEqual(c.executed, ["r0"]);
  assert.ok(c.status.some(([r, s]) => r === "r0" && s === "cancelled"), `run status: ${JSON.stringify(c.status)}`);
  assert.deepEqual(c.finished, [["cancelled", "CANCELLED"]]);
});
