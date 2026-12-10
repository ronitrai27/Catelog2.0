import type { Mode } from "../mode";

/**
 * What changes with the mode. Since Phase 3 the mode no longer swaps the prompt or hides tools: Chef is one agent
 * with one system prompt and all its tools in both modes. Pipeline mode means the pipeline-creation skill is loaded
 * (its body sits in the history, its pipeline_* tools are bound) and the turn gets one extra note. The skill is
 * loaded on entry by the guard (or by Chef itself with load_skill) and its tools are unbound on exit.
 */
export type TurnFacts = {
  /** The mode changed on this very message. */
  modeChanged: boolean;
};

export type ModeConfig = {
  /** Extra per-turn note, appended after the history (the cached prefix stays stable). Empty for none. */
  note: (f: TurnFacts) => string;
};

/** What the user can ask for in cooking mode, in plain words: told to them when Chef enters the mode. */
export const PIPELINE_CAN_ASK =
  "add, remove or swap a step, fill in the details for any step, run it (you press Run), stop it, or ask what it found";

export const MODE_CONFIG: Record<Mode, ModeConfig> = {
  chef: {
    note: ({ modeChanged }) =>
      modeChanged
        ? "The user just left pipeline mode and is back to normal chat (the pipeline tools are put away; the pipeline itself is still saved). Say so in one short sentence, then answer their message as usual."
        : "",
  },
  pipeline: {
    note: ({ modeChanged }) =>
      (modeChanged
        ? "You have just switched into pipeline (cooking) mode on this message; the user already sees a \"Cooking mode activated\" badge. " +
          "Open with one short friendly sentence saying you will build the pipeline with them, then handle their message. " +
          `End your reply with one line telling them what they can ask here: ${PIPELINE_CAN_ASK}. `
        : "You are in pipeline (cooking) mode: keep working on the user's pipeline; do not announce the mode again. ") +
      "Follow the pipeline-creation skill: where it differs from your general rules, it wins.",
  },
};
