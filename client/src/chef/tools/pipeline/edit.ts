import { z } from "zod";
import { api } from "../../../../convex/_generated/api";
import type { Op, PipelineView } from "../../../../convex/lib/pipelineOps";
import { toolSignal } from "../context";
import { parsePipelineSelection } from "../selection";
import { connectWithModel } from "./link";
import { NO_PIPELINE, PLAN, fail, findStep, isFail, pid, readPipeline, request, thrown, warn, type PipeResult } from "./shared";

const StepRef = z.union([z.string(), z.number()]).describe('The step: its id from the pipeline text (s2), its position (2) or its agent\'s name.');
const AgentRef = z.string().trim().min(1).max(80).describe("The agent's slug from pipeline_find_agents or the user's pick (its name works too).");

const EditOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), agent: AgentRef, at: z.number().int().min(1).max(10).optional().describe("1-based position; omit to add at the end.") }),
  z.object({ op: z.literal("remove"), step: StepRef }),
  z.object({ op: z.literal("move"), step: StepRef, to: z.number().int().min(1).max(10).describe("New 1-based position.") }),
  z.object({ op: z.literal("replace"), step: StepRef, agent: AgentRef }),
  z.object({ op: z.literal("rename"), name: z.string().trim().min(1).max(80) }),
]);

export const PipelineEditArgs = z.object({
  plan: z.string().max(240).default("").describe(PLAN("what you are changing in the pipeline").description),
  ops: z.array(EditOp).min(1).max(30).describe("Every change for this request, in order, in one call."),
  new: z.boolean().default(false).describe("true only when the user asks for a separate, new pipeline; otherwise the chat's pipeline is edited (or created if none)."),
});

const Value = z.union([z.string(), z.number(), z.boolean()]);
export const PipelineSetInputsArgs = z.object({
  plan: z.string().max(240).default("").describe(PLAN("which inputs you are filling and from what the user said").description),
  inputs: z
    .array(z.object({ step: StepRef, values: z.record(z.string(), Value).describe('Field name → value, e.g. {"industry": "SaaS", "count": 50}. An empty string clears a field.') }))
    .min(1)
    .max(10)
    .describe("Every step you can fill now, in one call: required AND optional fields the user gave a value for. Use only the field names the pipeline lists."),
});

/** The view as text plus what to do next, so the model always knows the shape it is talking about. */
const nextStep = (v: PipelineView) =>
  v.steps.length === 0
    ? "The pipeline is empty."
    : v.ready
      ? "Nothing required is missing. If the user already gave something for a field listed as optional (how many, region, tone...), set it now; then call pipeline_run to show the Run button (it starts nothing)."
      : "Fill what the user already told you with pipeline_set_inputs, optional fields included, then ask ONE short question for the rest.";

/**
 * pipeline_edit: add / remove / move / replace / rename, all-or-nothing, through `pipelines.applyOps`. Creates the
 * chat's pipeline on the first add. Steps are referred to by id, position or name; agents by slug or picked name.
 */
export async function pipelineEdit(rawArgs: unknown): Promise<PipeResult> {
  const req = request("pipeline_edit");
  if (isFail(req)) return req;
  const parsed = PipelineEditArgs.safeParse(rawArgs);
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return fail(`The pipeline_edit call was invalid (${why}). Each op is {op:"add",agent}, {op:"remove",step}, {op:"move",step,to}, {op:"replace",step,agent} or {op:"rename",name}.`);
  }
  const { ops, new: fresh } = parsed.data;
  const current = fresh ? null : (req.pipelineId ?? null);

  // a name from the user's pick maps to its slug; anything else is taken as a slug
  const picked = new Map((parsePipelineSelection(req.lastUserText) ?? []).map((p) => [p.name.toLowerCase(), p.slug]));
  const slugOf = (a: string) => picked.get(a.toLowerCase()) ?? a.toLowerCase();

  try {
    let view: PipelineView | null = null;
    if (current && ops.some((o) => "step" in o)) {
      view = await readPipeline(req, current);
      if (!view) return fail("This chat's pipeline was deleted. Start a new one: call pipeline_edit again with new: true.");
    }
    const out: Op[] = [];
    for (const o of ops) {
      if (o.op === "rename") {
        out.push({ op: "rename", name: o.name });
        continue;
      }
      if (o.op === "add") {
        out.push({ op: "add", slug: slugOf(o.agent), ...(o.at ? { at: o.at - 1 } : {}) });
        continue;
      }
      if (!current || !view) return fail(`There is no pipeline yet, so there is no step "${String(o.step)}" to ${o.op}. Add steps first.`);
      const step = findStep(view, o.step);
      if (typeof step === "string") return fail(step);
      if (o.op === "remove") out.push({ op: "remove", stepId: step.stepId });
      else if (o.op === "move") out.push({ op: "move", stepId: step.stepId, to: o.to - 1 });
      else out.push({ op: "replace", stepId: step.stepId, slug: slugOf(o.agent) });
    }

    const r = await req.convex.mutation(api.pipelines.applyOps, { ...(current ? { pipelineId: pid(current) } : {}), ops: out });
    if (!r.ok) return fail(`Nothing was changed: ${r.message} Fix that and call pipeline_edit again.`);
    let v = r.pipeline as PipelineView;
    req.pipelineId = v.id;
    // the steps changed: match what the rules could not. The pipeline is already saved, whatever happens here
    let unmatched = false;
    if (out.some((o) => o.op !== "rename")) {
      const linked = await connectWithModel(req, v.id, toolSignal.getStore());
      v = linked.view ?? v;
      unmatched = linked.failed;
      if (unmatched) warn("pipeline-unmatched", "Some steps weren't auto-connected", "Fill the empty fields on the pipeline card.");
    }
    for (const [i, w] of v.warnings.entries()) warn(`pipeline-warning-${i}`, "Check your pipeline", w);
    return {
      ok: true,
      text: `${r.created ? "Created the pipeline. " : ""}${r.log.join(" ")}\n\n${v.text}\n\n${nextStep(v)}${unmatched ? "\nAutomatic field matching was unavailable for some steps: say so in a few words." : ""}`,
      card: { pipelineId: v.id },
    };
  } catch (e) {
    return thrown("pipeline_edit", e);
  }
}

/** pipeline_set_inputs: fills fields from what the user said, checked against each agent's input schema. */
export async function pipelineSetInputs(rawArgs: unknown): Promise<PipeResult> {
  const req = request("pipeline_set_inputs");
  if (isFail(req)) return req;
  if (!req.pipelineId) return NO_PIPELINE;
  const parsed = PipelineSetInputsArgs.safeParse(rawArgs);
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return fail(`The pipeline_set_inputs call was invalid (${why}). Send inputs: [{step, values: {field: value}}].`);
  }
  const pipelineId = req.pipelineId;
  try {
    const view = await readPipeline(req, pipelineId);
    if (!view) return fail("This chat's pipeline was deleted. Start a new one with pipeline_edit new: true.");
    const done: string[] = [];
    const problems: string[] = [];
    let last: PipelineView = view;
    for (const item of parsed.data.inputs) {
      const step = findStep(view, item.step);
      if (typeof step === "string") {
        problems.push(step);
        continue;
      }
      const r = await req.convex.mutation(api.pipelines.setInputs, { pipelineId: pid(pipelineId), stepId: step.stepId, values: item.values });
      if (!r.ok) problems.push(`${step.name}: nothing saved, ${r.message}`);
      else {
        done.push(`${step.name}: set ${Object.keys(item.values).join(", ")}`);
        last = r.pipeline as PipelineView;
      }
    }
    const text = [done.length ? `Saved. ${done.join("; ")}.` : "", problems.length ? `Problems: ${problems.join(" | ")}` : "", last.text, nextStep(last)].filter(Boolean).join("\n\n");
    return { ok: done.length > 0, text, card: { pipelineId } };
  } catch (e) {
    return thrown("pipeline_set_inputs", e);
  }
}
