import { microsToCredits, requestedUnits, runQuote, unitsProblem, type PlanMicros } from "../../src/lib/agent-display";
import type { Mapping } from "./pipelineIO";

/**
 * The most one pipeline step can cost, in credits. A per-unit plan is priced for the count the step will really
 * send: what was typed, else the schema's default. Only a count that comes from an earlier step is unknown until
 * that step has run, so it is priced at the plan's maximum. Shared by the card, the builder and the server's hold.
 */
export function stepPrice(
  plan: PlanMicros | null,
  mappings: Mapping[],
  manual: Record<string, unknown>,
  inputSchemaJson: string,
): { credits: number | null; problem: string | null } {
  let units: number | null = null;
  if (plan?.shape === "per_unit") {
    const typed = manual[plan.countKey];
    const empty = typed === undefined || typed === null || String(typed).trim() === "";
    const fromStep = mappings.some((m) => m.input === plan.countKey && m.source);
    if (!empty || !fromStep) units = requestedUnits(plan, manual, inputSchemaJson);
  }
  const micros = runQuote(plan, units ?? undefined).holdMicros;
  return { credits: micros ? microsToCredits(micros) : null, problem: unitsProblem(plan, units) };
}
