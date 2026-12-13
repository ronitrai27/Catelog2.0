import { ConvexError } from "convex/values";
import type { Id } from "../../../../convex/_generated/dataModel";
import { api } from "../../../../convex/_generated/api";
import type { PipelineView, StepView } from "../../../../convex/lib/pipelineOps";
import { chefRequest, type ChefRequest } from "../context";
import { asTransient } from "../transient";

/** Every pipeline tool returns this; the runtime turns the extras into UI events and state updates. */
export type PipeResult = {
  ok: boolean;
  text: string;
  /** Picker with one section per step (pipeline_find_agents). */
  pick?: PickStep[];
  /** The pipeline card to show (or refresh) in the chat. `runReady` highlights its Run button. */
  card?: { pipelineId: string; runReady?: boolean };
};

export type PickAgent = {
  slug: string;
  name: string;
  logoUrl?: string;
  ratingAvg: number;
  ratingCount: number;
  models: { id: string; provider?: string }[];
  /** One short line on how it connects: "gets company_name from step 1 · you give: product_role". */
  fit?: string;
};
export type PickStep = { role: string; agents: PickAgent[] };

export const PLAN = (what: string) =>
  ({ description: `Write this FIRST. One short sentence: ${what} (the user reads it).` }) as const;

export const fail = (text: string): PipeResult => ({ ok: false, text });

/** The request (Convex client with the user's token, chat id, current pipeline) or a readable failure. */
export function request(tool: string): ChefRequest | PipeResult {
  const req = chefRequest.getStore();
  if (!req) return fail(`${tool} is not available in this context. Tell the user something went wrong and to try again.`);
  return req;
}
export const isFail = (x: unknown): x is PipeResult => !!x && typeof x === "object" && "ok" in x && "text" in x;

/** A warning toast in the user's browser. It never blocks: the tool carries on. The same id replaces itself. */
export function warn(id: string, title: string, description?: string) {
  chefRequest.getStore()?.notify?.("notice", { level: "warning", id, title, description });
}

/** No pipeline yet in this chat. */
export const NO_PIPELINE = fail("There is no pipeline in this chat yet. Build one first: pipeline_find_agents, then pipeline_edit with the picked agents.");

export const pid = (id: string) => id as Id<"pipelines">;

/**
 * A thrown Convex call: a ConvexError carries a readable message (not signed in, bad id) and is final; anything else
 * is a network or server problem, worth one retry where the tool is safe to repeat.
 */
export function thrown(tool: string, e: unknown): PipeResult {
  if (e instanceof ConvexError) {
    const msg = (e.data as { message?: string })?.message ?? "the request was refused";
    return fail(`${tool} failed: ${msg}. Tell the user in one short sentence.`);
  }
  console.error(`[chef:${tool}] failed:`, e instanceof Error ? e.message : e);
  warn("pipeline-error", "The pipeline couldn't be updated", "A temporary error. Nothing was changed.");
  return asTransient(fail(`${tool} failed because of a temporary error. Nothing was changed. Tell the user briefly and offer to try again.`));
}

/** The pipeline as the agent reads it (priced). A missing or foreign pipeline reads as null. */
export async function readPipeline(req: ChefRequest, pipelineId: string): Promise<PipelineView | null> {
  const r = await req.convex.query(api.pipelines.summary, { pipelineId: pid(pipelineId) });
  return r.ok ? (r.pipeline as PipelineView) : null;
}

/** A step by its id ("s2"), position ("2", 2) or agent name (case-insensitive). */
export function findStep(view: PipelineView, ref: string | number): StepView | string {
  const r = String(ref).trim();
  const list = view.steps.map((s) => `${s.position}. ${s.name} (${s.stepId})`).join(", ") || "none";
  const byId = view.steps.find((s) => s.stepId.toLowerCase() === r.toLowerCase());
  if (byId) return byId;
  if (/^\d+$/.test(r)) {
    const byPos = view.steps.find((s) => s.position === Number(r));
    if (byPos) return byPos;
  }
  const n = r.toLowerCase();
  const byName = view.steps.filter((s) => s.name.toLowerCase() === n || s.slug === n);
  if (byName.length === 1) return byName[0];
  const loose = view.steps.filter((s) => s.name.toLowerCase().includes(n));
  if (loose.length === 1) return loose[0];
  return `No single step matches "${r}". Steps: ${list}. Use a step id like s2.`;
}

/** Statuses of a pipeline run that is still going. */
export const ACTIVE_RUN = new Set(["queued", "running"]);
