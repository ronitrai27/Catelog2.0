import { test } from "node:test";
import assert from "node:assert/strict";
import { gatedTools, getSkill, parseSkill, PIPELINE_SKILL, preloadMessages, skills, skillsPromptList, skillText, toolAllowed } from "./index";
import { ALL_TOOLS, CHEF_TOOLS, TOOL_POLICY } from "../tools";
import { parsePipelineSelection, pipelineSelectionMessage, parseSelection } from "../tools/selection";
import { findStep } from "../tools/pipeline/shared";
import type { PipelineView } from "../../../convex/lib/pipelineOps";

test("SKILL.md frontmatter is validated (Agent Skills format)", () => {
  const ok = parseSkill("---\nname: a-b\ndescription: does x. Use when y.\nallowed-tools: t1 t2\n---\n# Body\nstep");
  assert.deepEqual(ok, { name: "a-b", description: "does x. Use when y.", allowedTools: ["t1", "t2"], body: "# Body\nstep" });
  assert.throws(() => parseSkill("# no frontmatter"), /frontmatter/);
  assert.throws(() => parseSkill("---\nname: Bad_Name\ndescription: x\n---\nb"), /lowercase/);
  assert.throws(() => parseSkill("---\nname: a--b\ndescription: x\n---\nb"), /lowercase/);
  assert.throws(() => parseSkill("---\nname: ok\n---\nb"), /description/);
});

test("the pipeline skill loads and owns exactly the six pipeline tools, all real", () => {
  const s = getSkill(PIPELINE_SKILL);
  assert.ok(s, "pipeline-creation is found on disk");
  assert.deepEqual(s!.allowedTools, ["pipeline_find_agents", "pipeline_edit", "pipeline_set_inputs", "pipeline_run", "pipeline_stop", "pipeline_results"]);
  const names = new Set<string>(ALL_TOOLS.map((t) => t.name));
  for (const t of s!.allowedTools) {
    assert.ok(names.has(t), `${t} is a registered tool`);
    assert.ok(TOOL_POLICY[t], `${t} has a timeout/retry policy`);
    assert.ok(s!.body.includes(t), `${t} is explained in the skill`);
  }
  assert.ok(s!.body.length < 8000, "the skill stays small");
});

test("Chef's six tools and load_skill are never gated; pipeline tools only with the skill", () => {
  for (const t of [...CHEF_TOOLS.map((x) => x.name), "load_skill"]) {
    assert.ok(toolAllowed(t, []), `${t} is always available`);
    assert.ok(!gatedTools().has(t));
  }
  assert.equal(toolAllowed("pipeline_edit", []), false);
  assert.equal(toolAllowed("pipeline_edit", [PIPELINE_SKILL]), true);
  assert.equal(TOOL_POLICY.pipeline_edit.retries, 0, "an add retried after a saved timeout would add the step twice");
});

test("the prompt carries only names and descriptions; the body comes with load_skill", () => {
  const list = skillsPromptList();
  const s = getSkill(PIPELINE_SKILL)!;
  assert.ok(list.includes(`- ${s.name}: ${s.description}`));
  assert.ok(!list.includes("## The flow"));
  assert.equal(skills().size >= 1, true);
});

test("the guard's preload looks exactly like a model-made load_skill call", () => {
  const [ai, tool] = preloadMessages(PIPELINE_SKILL, "skill-t1");
  assert.equal(ai.tool_calls?.[0]?.name, "load_skill");
  assert.deepEqual(ai.tool_calls?.[0]?.args, { name: PIPELINE_SKILL });
  assert.equal(tool.tool_call_id, "skill-t1");
  assert.equal(tool.content, skillText(getSkill(PIPELINE_SKILL)!));
  assert.ok(String(tool.content).startsWith(`Loaded skill: ${PIPELINE_SKILL}\n`), "the compaction check keys on this header");
});

test("the pipeline picker's message round-trips and never looks like a single-agent pick", () => {
  const msg = pipelineSelectionMessage([{ name: "Lead Scout", slug: "lead-scout" }, { name: "ColdCraft", slug: "coldcraft" }]);
  assert.deepEqual(parsePipelineSelection(msg), [{ name: "Lead Scout", slug: "lead-scout" }, { name: "ColdCraft", slug: "coldcraft" }]);
  assert.equal(parseSelection(msg), null);
  assert.equal(parsePipelineSelection('Selected agent: "Lead Scout"'), null);
});

test("steps are found by id, position or name", () => {
  const view = { steps: [{ stepId: "s1", position: 1, name: "Lead Scout", slug: "lead-scout" }, { stepId: "s2", position: 2, name: "ColdCraft", slug: "coldcraft" }] } as unknown as PipelineView;
  const id = (r: string | number) => (x => (typeof x === "string" ? x : x.stepId))(findStep(view, r));
  assert.equal(id("s2"), "s2");
  assert.equal(id(2), "s2");
  assert.equal(id("2"), "s2");
  assert.equal(id("coldcraft"), "s2");
  assert.equal(id("lead"), "s1");
  assert.match(id("s9"), /No single step matches/);
});
