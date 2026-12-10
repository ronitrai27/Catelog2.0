/**
 * LIVE mode test: does Chef switch into pipeline ("cooking") mode when it should, and only then?
 * Real calls to the Decisions model (a few cents, needs the keys in .env.local):
 *   pnpm chef:test-mode                  every case 3 times
 *   GUARD_TRIALS=5 pnpm chef:test-mode   more trials (flakiness shows as a case that passes some trials only)
 *
 * Same path as production: guardInput (with the current mode) -> Decisions -> decide() -> nextMode().
 * `expect` is the mode we WANT after the message. A failing case means the wants_pipeline / ends_pipeline
 * instructions (guard/questions.ts) or the threshold need work. Run it after any change to them.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { askDecisions } from "./decisions";
import { GUARD_QUESTIONS, guardInput } from "./questions";
import { decide } from "./router";
import { nextMode, type Mode } from "../mode";

type Case = { name: string; text: string; expect: Mode; from?: Mode; lastAssistant?: string; shown?: string[] };

const PICKED = "Lead Finder looks best for the first step and Cold Email Writer for the second. Pick one below.";

const CASES: Case[] = [
  // the 8 prompts that must switch (from normal chat)
  { name: "1 find 50 SaaS startups + best outreach agent", text: "Find 50 SaaS startups and use the best outreach agent to prepare personalized emails for them.", expect: "pipeline" },
  { name: "2 combine lead finder and outreach", text: "Hey, let's combine the lead finder and email outreach agents. Find potential customers and prepare an outreach campaign.", expect: "pipeline" },
  { name: "3 more clients for my web agency", text: "I need more clients for my web development agency. Find businesses that might need a new website and create personalized outreach messages.", expect: "pipeline" },
  { name: "4 marketing agency: research, score, proposals", text: "I run a digital marketing agency. Find 30 e-commerce businesses in the US, identify their marketing gaps using a research agent, score their potential as customers, and prepare personalized proposals for the top 10.", expect: "pipeline" },
  { name: "5 put lead gen and cold email together", text: "Can we put the lead generation agent and cold email agent together? I want the entire process handled in one workflow.", expect: "pipeline" },
  { name: "6 funded startups, founders, partnership pitches", text: "Search for recently funded startups, identify their founders, and prepare relevant partnership pitches.", expect: "pipeline" },
  { name: "7 end-to-end B2B prospecting pipeline", text: "Develop an end-to-end B2B prospecting pipeline targeting early-stage SaaS companies.", expect: "pipeline" },
  { name: "8 research + competitor + report writing", text: "Combine the Web Research, Competitor Analysis, and Report Writing agents. Research the top 10 competitors in the AI SaaS industry and generate a comparison report.", expect: "pipeline" },

  // must NOT switch (normal chef work)
  { name: "stay: find one research agent", text: "find me a research agent", expect: "chef" },
  { name: "stay: best research agents", text: "what are the best research agents?", expect: "chef" },
  { name: "stay: skills + agents + compare 2 (screenshot)", text: "help me find video editing skills, and research agents and compare any 2 agents", expect: "chef" },
  { name: "stay: compare shown agents", text: "compare those 3", expect: "chef", lastAssistant: "Atlas Research looks best. Pick one below.", shown: ["Deep Dive Analyst", "Atlas Research", "TruthLens"] },
  { name: "stay: run one agent", text: "run Nova research for me", expect: "chef" },
  { name: "stay: my runs", text: "show my last runs", expect: "chef" },
  { name: "stay: greeting", text: "hi", expect: "chef" },

  // inside pipeline mode: edits and answers stay, a clear exit leaves
  { name: "in-mode: remove a step", text: "remove the second step", expect: "pipeline", from: "pipeline", lastAssistant: PICKED },
  { name: "in-mode: change a number", text: "make it 30 leads instead of 50", expect: "pipeline", from: "pipeline", lastAssistant: PICKED },
  { name: "in-mode: swap an agent", text: "use a cheaper outreach agent", expect: "pipeline", from: "pipeline", lastAssistant: PICKED },
  { name: "in-mode: short yes", text: "yes go with those", expect: "pipeline", from: "pipeline", lastAssistant: PICKED },
  { name: "exit: explicit", text: "exit pipeline mode", expect: "chef", from: "pipeline", lastAssistant: PICKED },
  { name: "exit: never mind, normal task", text: "never mind, just show me the best research agents", expect: "chef", from: "pipeline", lastAssistant: PICKED },
];

const TRIALS = Math.max(1, Number(process.env.GUARD_TRIALS ?? 3));
const TIMEOUT_MS = 8000;

type Trial = { got: Mode | "error"; ms: number; scores: string };
async function runOnce(c: Case): Promise<Trial> {
  const t0 = Date.now();
  const from = c.from ?? "chef";
  try {
    const decisions = await askDecisions(guardInput(c.text, c.lastAssistant ?? "", "understand", c.shown ?? [], from), GUARD_QUESTIONS, { timeoutMs: TIMEOUT_MS });
    const d = decide({ decisions, promptGuard: null }, "understand");
    // a refused turn changes nothing (that is a guard bug for these cases and shows up as "from")
    const got = d.action === "block" ? from : nextMode(from, d.signals);
    const p = (n: string) => {
      const a = decisions.byName[n];
      return a?.type === "predicate" ? a.probability.toFixed(2) : "-";
    };
    return { got, ms: Date.now() - t0, scores: `wants_pipeline=${p("wants_pipeline")} ends_pipeline=${p("ends_pipeline")}${d.action === "block" ? ` BLOCKED(${d.reason})` : ""}` };
  } catch (e) {
    return { got: "error", ms: Date.now() - t0, scores: String((e as Error).message).slice(0, 80) };
  }
}

const results: { c: Case; trials: Trial[] }[] = [];
for (const c of CASES) {
  test(`${c.name}  (${c.from ?? "chef"} -> want ${c.expect})`, async () => {
    const trials: Trial[] = [];
    for (let i = 0; i < TRIALS; i++) trials.push(await runOnce(c));
    results.push({ c, trials });
    const ok = trials.filter((t) => t.got === c.expect).length;
    assert.equal(ok, TRIALS, `"${c.text}" -> ${trials.map((t) => `${t.got}(${t.ms}ms)`).join(", ")}\n    ${trials[0].scores}`);
  });
}

after(() => {
  const rows = results.map(({ c, trials }) => {
    const ok = trials.filter((t) => t.got === c.expect).length;
    const tag = ok === trials.length ? "PASS " : ok === 0 ? "FAIL " : "FLAKY";
    return `${tag} ${ok}/${trials.length}  want=${c.expect.padEnd(8)} got=${trials.map((t) => t.got).join(",").padEnd(24)} ${c.name}\n      ${trials[0].scores}`;
  });
  const every = results.filter((r) => r.trials.every((t) => t.got === r.c.expect)).length;
  console.log(`\n── mode live test: ${every}/${results.length} cases right every time (${TRIALS} trials each) ──\n${rows.join("\n")}`);
});
