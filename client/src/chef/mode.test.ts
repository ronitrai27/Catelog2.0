import { test } from "node:test";
import assert from "node:assert/strict";
import { nextMode, MODES } from "./mode";
import { MODE_CONFIG } from "./heavy/modes";
import { HEAVY_SYSTEM_PROMPT } from "./heavy/prompt";
import { INSTANT_SYSTEM_PROMPT } from "./instant/prompt";

const sig = (wantsPipeline: boolean, endsPipeline = false) => ({ wantsPipeline, endsPipeline });

test("chef mode: a pipeline request switches, anything else stays", () => {
  assert.equal(nextMode("chef", sig(true)), "pipeline");
  assert.equal(nextMode("chef", sig(false)), "chef");
  // "end" means nothing outside pipeline mode
  assert.equal(nextMode("chef", sig(false, true)), "chef");
});

test("pipeline mode is sticky: edits and replies stay, only a clear exit leaves", () => {
  assert.equal(nextMode("pipeline", sig(false)), "pipeline");
  assert.equal(nextMode("pipeline", sig(true)), "pipeline");
  assert.equal(nextMode("pipeline", sig(false, true)), "chef");
});

test("leaving and asking for a pipeline in one message stays in pipeline mode", () => {
  assert.equal(nextMode("pipeline", sig(true, true)), "pipeline");
});

test("every mode has a note; the pipeline note makes the skill win", () => {
  for (const m of MODES) assert.equal(typeof MODE_CONFIG[m].note, "function");
  assert.match(MODE_CONFIG.pipeline.note({ modeChanged: false }), /pipeline-creation skill/);
});

test("the turn note announces a switch once and then only reminds", () => {
  const on = MODE_CONFIG.pipeline.note({ modeChanged: true });
  const stay = MODE_CONFIG.pipeline.note({ modeChanged: false });
  assert.match(on, /Cooking mode activated/);
  assert.match(on, /what they can ask/);
  assert.match(stay, /do not announce/);
  assert.match(MODE_CONFIG.chef.note({ modeChanged: true }), /back to normal chat/);
  assert.equal(MODE_CONFIG.chef.note({ modeChanged: false }), "");
});

test("normal Chef's prompt names all six tools and tells it to offer next steps", () => {
  for (const t of ["find_agents", "find_skills", "get_agent_details", "propose_run", "list_my_runs", "get_run_results"]) {
    assert.ok(HEAVY_SYSTEM_PROMPT.includes(t), `${t} is in the Chef prompt`);
  }
  assert.match(HEAVY_SYSTEM_PROMPT, /End almost every reply with one short, specific offer of help/);
  assert.match(HEAVY_SYSTEM_PROMPT, /list your abilities in plain words/);
});

test("both prompts know pipelines are built with the skill, and no longer say it is coming", () => {
  assert.match(HEAVY_SYSTEM_PROMPT, /load_skill/);
  assert.match(HEAVY_SYSTEM_PROMPT, /pipeline-creation/);
  assert.match(HEAVY_SYSTEM_PROMPT, /you never start it/);
  assert.doesNotMatch(HEAVY_SYSTEM_PROMPT, /coming next/);
  assert.match(INSTANT_SYSTEM_PROMPT, /6 things/);
  assert.match(INSTANT_SYSTEM_PROMPT, /\*\*pipeline\*\*/);
  assert.doesNotMatch(INSTANT_SYSTEM_PROMPT, /coming next/);
});
