import type { AsyncLocalStorage } from "node:async_hooks";
import { sharedStorage } from "../shared-storage";
import type { ConvexHttpClient } from "convex/browser";
import type { GuardSignals } from "../guard/router";
import type { FindAgentsResult } from "./find-agents";
import type { MyRun } from "./list-my-runs";
import type { TestFault } from "../testing";
import type { Mode } from "../mode";
import type { ShownAgents } from "../state";
import type { PickStep } from "./pipeline/shared";

/**
 * Per-request context for tools and agent middleware. The graph is built once per process, but the Convex client
 * carries the signed-in user's token, so the route sets this at the start of each request and everything reads it
 * from here. It never goes into the checkpoint.
 */
/** Settles when the guard has decided: "instant" (chit-chat answer allowed), "heavy" (a task), or "drop" (refused). */
export type GuardGate = { promise: Promise<"instant" | "heavy" | "drop">; settle: (v: "instant" | "heavy" | "drop") => void };
export function createGuardGate(): GuardGate {
  let settle!: GuardGate["settle"];
  const promise = new Promise<"instant" | "heavy" | "drop">((r) => (settle = r));
  return { promise, settle };
}

/**
 * The abort signal of the tool attempt that is running now. It fires when the attempt times out or the user stops the
 * turn, so a tool that is between steps can stop instead of finishing work nobody is waiting for.
 */
export const toolSignal: AsyncLocalStorage<AbortSignal> = sharedStorage("toolSignal");

export type ToolStatus = "queued" | "running" | "done" | "error";

/** Live events the agent sends to the browser while it works (the route turns them into SSE frames). */
export type HeavyEvent =
  /** The model's final answer for this turn (no tool calls): the turn is over for the user. */
  | { t: "answer"; text: string }
  | { t: "reasoning"; id: string; text: string }
  | { t: "reasoning_end"; id: string; durationMs: number }
  | {
      t: "tool";
      id: string;
      step: number;
      name: string;
      status: ToolStatus;
      args: unknown;
      output?: string;
      /** 1 on the first try, 2 on the retry. */
      attempt?: number;
      maxAttempts?: number;
      /** Server-measured total time of the tool (all attempts), on done/error. */
      durationMs?: number;
      /** Every attempt with its own time and outcome. */
      attempts?: { attempt: number; ms: number; outcome: string }[];
    }
  | {
      t: "agents";
      id: string;
      step: number;
      needsChoice: boolean;
      preselect?: string;
      /** What this search was for (the model's query): the heading of its section when several searches share one picker. */
      label?: string;
      agents: { slug: string; name: string; logoUrl?: string; ratingAvg: number; ratingCount: number; models: { id: string; provider?: string }[]; hosting?: "marketplace" | "self_hosted" }[];
    }
  | {
      t: "skills";
      id: string;
      step: number;
      skills: { slug: string; name: string; description: string; categories: string[]; ratingAvg: number; ratingCount: number; repo: string | null; license: string }[];
    }
  | { t: "runs"; id: string; step: number; runs: MyRun[] }
  | { t: "proposal"; id: string; step: number; proposalId: string; agentNames: string[]; totalCredits: number; enough: boolean }
  | { t: "token"; text: string }
  /** The guard's verdict, sent the moment it is known (not when the whole first step ends). */
  | {
      t: "guard";
      blocked: boolean;
      modelKind: "instant" | "heavy";
      hardened: boolean;
      reason: string;
      ms: number;
      detail: Record<string, unknown>;
    }
  /** Which model the agent runs on this turn (and when it escalates). */
  | { t: "agent_model"; model: string; tier: "heavy" | "instant"; complexity: string; step: number }
  /** Chef changed mode this turn (sent only on a change): the UI shows a badge. */
  | { t: "mode"; id: string; mode: Mode; from: Mode }
  /** pipeline_find_agents: a picker with one section per stage; the user confirms one agent per stage. */
  | { t: "pipeline_pick"; id: string; step: number; steps: PickStep[] }
  /** The chat's pipeline card (live from Convex). `runReady` once pipeline_run has put the Run button up. */
  | { t: "pipeline"; id: string; step: number; pipelineId: string; runReady?: boolean };

export type ChefRequest = {
  /** Lets the speculative instant model stop the moment the guard says the turn is a task, so the agent starts right away. */
  gate?: GuardGate;
  convex: ConvexHttpClient;
  /** The chat this turn belongs to (proposals and the runs they start are tied to it). */
  chatId?: string;
  /** The user message this turn answers: groups the agent cards shown in one turn (see ShownAgents). */
  turnId?: string;
  /** What the human actually typed this turn (after the regex clean-up). Tools trust this over anything the model passes in. */
  lastUserText: string;
  /** Sends a live event to the user's browser (e.g. a "notice" toast) while a tool is still working. */
  notify?: (event: string, data: unknown) => void;
  /** Agent events (reasoning, tool progress, cards, answer tokens) out to the browser. */
  emit?: (e: HeavyEvent) => void;
  /** The guard classifiers, started by the route before the graph runs (the guard node awaits this). */
  preGuard?: Promise<import("../guard/node").ClassifierResults>;
  /** Routing signals from the guard's Decisions call. */
  signals?: GuardSignals;
  /** The mode this turn runs in, set by the guard node (and by load_skill when Chef loads the pipeline skill itself). */
  mode?: Mode;
  /** The chat's pipeline (from graph state), read and updated by the pipeline tools during the turn. */
  pipelineId?: string | null;
  /** find_agents on the user's own words, started as soon as the guard says "task"; reused when the model asks the same. */
  speculative?: Promise<FindAgentsResult | null> | null;
  /** Fires when the user presses Stop (the request is aborted). */
  signal?: AbortSignal;
  /** Per-stage timings of this turn, printed by the route. */
  timing?: import("../timing").Timing;
  /** Testing mode only: inject tool faults (#timeout, #fail, #failall in the message). */
  testFault?: TestFault;
  /** Per-turn counters: model step number, and the run note fetched once per turn. */
  turn: { step: number; modeChanged?: boolean; runNote?: Promise<string>; pipelineNote?: Promise<string>; noReasoning?: boolean; toolCalls?: number; tier?: "heavy" | "instant"; forceHeavy?: boolean; modelErrors?: string[]; proposing?: boolean; changed?: { skills?: string[]; mode?: Mode }; shown?: ShownAgents };
};

export const chefRequest: AsyncLocalStorage<ChefRequest> = sharedStorage("request");
