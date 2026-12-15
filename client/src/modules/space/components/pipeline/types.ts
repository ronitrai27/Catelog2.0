import type { FlatField, Mapping } from "../../../../../convex/lib/pipelineIO";
import type { PlanMicros } from "@/lib/agent-display";

/** A next-step candidate as returned by `api.pipeline.candidates` / `starters`. */
export type AgentCard = {
  id: string;
  slug: string;
  name: string;
  description: string;
  logoUrl: string | null;
  tags: string[];
  ratingAvg: number;
  inputSchemaJson: string;
  outputSchemaJson: string;
  /** Cheapest price in micros (before the platform fee). */
  minMicros: number | null;
  /** Per-unit plans only: the step's price follows its count. */
  unitPlan?: PlanMicros | null;
};

export type StepStatus = "idle" | "running" | "succeeded" | "failed" | "skipped";

export type Step = {
  id: string;
  agent: AgentCard;
  inputs: FlatField[];
  outputs: FlatField[];
  /** How earlier outputs fill this step's inputs. Source paths are `<stepId>.<field>`. Empty for the first step. */
  mappings: Mapping[];
  /** Values the user typed, by input path. */
  manual: Record<string, string>;
  status: StepStatus;
  runId?: string;
  charged?: number;
  error?: string;
};

/** Output fields of every step before `index`, each path prefixed with its step id. */
export function upstreamFields(steps: Step[], index: number): Array<FlatField & { stepId: string; stepName: string }> {
  return steps.slice(0, index).flatMap((s, step) =>
    s.outputs.map((f) => ({ ...f, path: `${s.id}.${f.path}`, step, stepId: s.id, stepName: s.agent.name })),
  );
}

/** Top-level inputs a person can fill (shared with the server's checks). */
export { editableInputs } from "../../../../../convex/lib/pipelineIO";
