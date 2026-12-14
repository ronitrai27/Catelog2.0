import { interrupt, type GraphNode } from "@langchain/langgraph";
import { AIMessage } from "@langchain/core/messages";
import { ChefGraphState, HitlDecision } from "../state";

/** The fixed reply for each answer. No model call: the facts are known and nothing here should be reworded. */
export function hitlReply(d: HitlDecision, names: string[], credits: number): string {
  const who = names.join(" and ");
  if (d.decision === "approved") {
    return (
      `Approved. ${credits > 0 ? `${credits} credits are held now.` : `Nothing is held yet: the price is set by how many you ask for.`} ` +
      `Fill in the input for ${who} above and press Run: I'll send it to the marketplace ` +
      `and open the live run in the side sheet. ${names.length > 1 ? "They run" : "It runs"} in the background, so keep asking me anything; ` +
      "I'll post here as soon as the output is ready."
    );
  }
  if (d.decision === "failed") {
    return (
      `I couldn't start ${who}: ${d.reason ?? "something went wrong"}. Nothing was held or charged. ` +
      "If you want, I can look for other agents that can do this task."
    );
  }
  if (d.decision === "expired") return `That approval for ${who} expired after 10 minutes, so nothing was held. Ask me again whenever you want to run it.`;
  return `Okay, I won't run ${who}. Nothing was held or charged.`;
}

/**
 * Human in the loop. The agent already answered the propose_run call with a "card is shown" tool result and stopped;
 * the graph waits here until the route resumes it with Command({ resume: HitlDecision }). The decision was already
 * recorded in Convex (and approved runs held) before the resume. Nothing before interrupt() has side effects, so the
 * replay on resume is safe.
 */
export const hitlNode: GraphNode<typeof ChefGraphState> = async (state) => {
  const p = state.proposal;
  if (!p) return {};
  const raw = interrupt({ proposalId: p.proposalId, agentNames: p.agentNames, totalCredits: p.totalCredits, expiresAt: p.expiresAt });
  const parsed = HitlDecision.safeParse(raw);
  const d: HitlDecision =
    parsed.success && parsed.data.proposalId === p.proposalId ? parsed.data : { proposalId: p.proposalId, decision: "denied", runIds: [] };
  // the reply states the decision, so the model sees it in the history next turn (run ids reach it through the run note)
  return { messages: [new AIMessage(hitlReply(d, p.agentNames, p.totalCredits))], proposal: null };
};
