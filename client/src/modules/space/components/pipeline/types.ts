import type { FlatField, Mapping } from "../../../../../convex/lib/pipelineIO";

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
  return steps.slice(0, index).flatMap((s) =>
    s.outputs.map((f) => ({ ...f, path: `${s.id}.${f.path}`, stepId: s.id, stepName: s.agent.name })),
  );
}

/** Top-level inputs a person can fill. File uploads are not offered in v1. */
export const editableInputs = (inputs: FlatField[]) =>
  inputs.filter((f) => !f.path.includes(".") && !f.path.includes("[]") && f.sem !== "file_base64" && f.sem !== "file_name");
