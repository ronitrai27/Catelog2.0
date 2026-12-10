/**
 * Chef's two modes. `chef` is the normal assistant (find, compare, run one agent). `pipeline` ("cooking mode") is the
 * same Chef working on a pipeline: a chain of agents where one's output feeds the next.
 *
 * The mode is decided by code, once per user message, from the guard's answers (guard/router.ts): no tool call, no
 * extra model round-trip, and a mode the model cannot flip by itself. It is kept in the graph state (checkpoint) so it
 * stays for the following messages, until the user leaves it.
 */
export const MODES = ["chef", "pipeline"] as const;
export type Mode = (typeof MODES)[number];

export type ModeSignals = {
  /** The message asks to chain / combine agents, or to build, edit or run such a pipeline. */
  wantsPipeline: boolean;
  /** The message asks to stop and go back to normal chat. */
  endsPipeline: boolean;
};

/**
 * The mode for the next turn. Sticky: while in pipeline mode every message (edits, answers, "run it") stays in it
 * unless the user clearly leaves. A message that both leaves and asks for a pipeline ("forget that, build a new
 * one") stays in.
 */
export function nextMode(current: Mode, s: ModeSignals): Mode {
  if (current === "pipeline") return s.endsPipeline && !s.wantsPipeline ? "chef" : "pipeline";
  return s.wantsPipeline ? "pipeline" : "chef";
}
