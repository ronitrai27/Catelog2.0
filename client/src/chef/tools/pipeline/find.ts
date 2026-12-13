import { z } from "zod";
import { api } from "../../../../convex/_generated/api";
import { findAgents, searchWasDegraded, type AgentCard, type FindAgentsResult } from "../find-agents";
import { isTransientResult, asTransient } from "../transient";
import { PLAN, fail, isFail, readPipeline, request, warn, type PickAgent, type PickStep, type PipeResult } from "./shared";

export const PipelineFindArgs = z.object({
  plan: z.string().max(240).default("").describe(PLAN("the stages you are searching for").description),
  steps: z
    .array(
      z.object({
        role: z.string().trim().min(1).max(60).describe('What this step does, as a short role: "lead finder", "outreach writer".'),
        query: z.string().trim().min(1).max(200).describe("The search for this step in plain words, from the user's request (e.g. find SaaS startup leads)."),
      }),
    )
    .min(1)
    .max(10)
    .describe("Every stage of the pipeline, in run order, all in this one call."),
});

const PER_STEP = 4;

type Fit = { slug: string; usable: boolean; score: number; fed: string[]; needs: string[] };

const fitLine = (f: Fit | undefined, stepNo: number) => {
  if (!f) return undefined;
  const parts: string[] = [];
  if (f.fed.length) parts.push(`gets ${f.fed.slice(0, 3).join(", ")} from step ${stepNo - 1}`);
  if (f.needs.length) parts.push(`you give: ${f.needs.slice(0, 3).join(", ")}`);
  return parts.join(" · ") || undefined;
};

/**
 * pipeline_find_agents: one marketplace search per stage (hosted agents only). Each stage keeps the search's order (who
 * does the job best), and never offers the agent already taken for an earlier stage. `pipeline.fit` drops agents that
 * can't run in a pipeline and says what each gets from the stages before. One picker, a section per stage. Never throws.
 */
export async function pipelineFindAgents(rawArgs: unknown): Promise<PipeResult> {
  const req = request("pipeline_find_agents");
  if (isFail(req)) return req;
  const parsed = PipelineFindArgs.safeParse(rawArgs);
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return fail(`The pipeline_find_agents call was invalid (${why}). Call it again with steps: [{role, query}, ...] in run order.`);
  }
  const stages = parsed.data.steps;

  // steps already in this chat's pipeline feed the first new stage
  let base: string[] = [];
  if (req.pipelineId) base = ((await readPipeline(req, req.pipelineId).catch(() => null))?.steps ?? []).map((s) => s.slug);

  req.notify?.("notice", { level: "loading", id: "pipeline-find", title: "Finding agents for each step…" });
  const found: FindAgentsResult[] = await Promise.all(
    stages.map((s) => findAgents({ query: s.query, mode: "task", hosting: "marketplace", limit: PER_STEP + 2 })),
  ).finally(() => req.notify?.("notice", { level: "done", id: "pipeline-find", title: "" }));
  const degraded = searchWasDegraded(req);
  if (degraded) warn("pipeline-degraded", "Smart search is unavailable", "Using a simpler match, so results may be less accurate.");
  if (found.every((f) => !f.ok)) {
    const r = fail(`The searches failed: ${found[0].text}`);
    return found.some((f) => isTransientResult(f)) ? asTransient(r) : r;
  }

  const sections: PickStep[] = [];
  const lines: string[] = [];
  const chain = [...base]; // agents already placed: in the pipeline, or the best pick of an earlier stage
  for (const [i, stage] of stages.entries()) {
    const no = base.length + i + 1;
    const res = found[i];
    let agents: AgentCard[] = res.ok ? res.agents.filter((a) => a.hosting !== "self_hosted") : [];
    let fits = new Map<string, Fit>();
    const onlyTaken = agents.length > 0 && agents.every((a) => chain.includes(a.slug));
    agents = agents.filter((a) => !chain.includes(a.slug));
    if (agents.length) {
      try {
        const f = (await req.convex.query(api.pipeline.fit, { slugs: agents.map((a) => a.slug), upstreamSlugs: chain })) as Fit[];
        fits = new Map(f.map((x) => [x.slug, x]));
        // can't run inside a pipeline (self-hosted, paused): never offered
        agents = agents.filter((a) => fits.get(a.slug)?.usable);
      } catch (e) {
        console.error("[chef:pipeline_find_agents] fit failed:", e instanceof Error ? e.message : e);
      }
    }
    agents = agents.slice(0, PER_STEP);
    const picks: PickAgent[] = agents.map((a) => ({
      slug: a.slug,
      name: a.name,
      logoUrl: a.logoUrl,
      ratingAvg: a.ratingAvg,
      ratingCount: a.ratingCount,
      models: a.models,
      fit: fitLine(fits.get(a.slug), no),
    }));
    sections.push({ role: stage.role, agents: picks });
    if (picks.length === 0) {
      warn(`pipeline-empty-${no}`, `No agent for step ${no}`, stage.role);
      lines.push(`Step ${no}, ${stage.role}: no ${onlyTaken ? "other " : ""}hosted agent found${res.ok ? "" : " (the search failed)"}${onlyTaken ? " (the only match is already used in an earlier step)" : ""}. Tell the user this step has none; suggest dropping it or describing it differently. Never invent one.`);
      continue;
    }
    lines.push(
      `Step ${no}, ${stage.role}:\n` +
        picks.map((p, k) => `  ${k + 1}. ${p.name} (slug ${p.slug}, ${p.ratingAvg.toFixed(1)}★ from ${p.ratingCount})${p.fit ? ` · ${p.fit}` : ""}`).join("\n"),
    );
    chain.push(picks[0].slug); // the best pick is what the next stage is ranked against
  }

  return {
    ok: true,
    text:
      `Pipeline search, best fit first in each step:\n${lines.join("\n")}\n\n` +
      "The user sees a picker with one section per step and confirms one agent per step. Do not list the agents again: in 2-3 short lines say which look strongest and why, then ask them to pick. " +
      'Build only after their pick arrives (a message starting "Selected for the pipeline:").' +
      (degraded ? " The main search database was unreachable, so these come from a simpler match: say so in one short sentence." : ""),
    pick: sections,
  };
}
