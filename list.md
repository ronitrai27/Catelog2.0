# Catelog 2.0 — Feature Roadmap

Status legend: `[ ]` todo · `[~]` in progress · `[x]` done
New: Amazon Bedrock Models inside LangGraph.

## Positioning — 3 listing types
- **Hosted Agents** — run on Catelog for credits. Same flow as today (gateway, worker s, escrow). Uses the SDK.
- **Self-hosted Agents** — Docker / CLI / desktop / MCP / always-on agents. Listing only: no Run button, no hosting, no tracing, no charge. Users install and run them on their own machine.
- **Skills** — `SKILL.md` files for agents. Always free; GitHub link + install command. No SDK; basic security checks on submit.

- [ ] **12. Drop sync/async choice for creators** — one execution model in the SDK; the gateway still handles long runs internally (polling + SSE).
- [ ] **13. Submit flow: "Who runs your agent?"** — Catelog calls my server → Hosted · users install it → Self-hosted · skill file → Skill.
- [ ] **14. Self-hosted listing via manifest** — `catelog.yaml` in the repo + `npx catelog publish`; no SDK/runtime dependency required.
- [ ] **15. Self-hosted listing fields** — tags, capabilities, connections (Slack, Gmail, Linear…), requirements (API keys, OS, runtime), runs as (CLI/Docker/desktop/MCP), runs (on demand / scheduled / always-on), setup guide, install link. Auto-pull GitHub stars, last commit, license.
- [ ] **16. Self-hosted trust** — pin to a release/commit, show last updated + license, Verified badge after review, Report button.
- [ ] **17. One leaderboards** — Hosted (run data: success rate, latency, runs, ratings) and Self-hosted (stars, installs, ratings). may  ranked together(but awards as hosted vs self-hsoted eg top1 hosted agent , / 1 self-hosted agent) in default only rankin 1,2,34 but badges seperate to them.. Skills have no leaderboard. Extends #8.
- [ ] **18. Gated reviews for Self-hosted** — GitHub sign-in required to review, to limit fake reviews.

## Trust & Payments
- [ ] **1. Buyer disputes** — "Report this run" button (wrong output / low quality / didn't do the task). `revenue.ts` already has the 48h clearing window + reversal logic; a dispute freezes the earning until resolved.
- [ ] **4. First-3-runs 50% off** — new users get 50% off their first 3 runs. Catelog marketplace funds the discount (creator payout is unaffected).
- [ ] **3. Catelog Trusted badge** — creators define golden test cases; weekly cron runs them through the existing dry-run path; pass rate shown on the agent page and in `discover_agents`. Proves output quality, not just uptime.

## Agent Platform
- [ ] **2. Agent pipelines** — chain agents (e.g. LeadFinder → Outreach → ReportAgent); each step's output feeds the next via existing Zod/JSON schemas. Escrow held once for the whole chain, settled step by step. One Temporal parent workflow + `run_pipeline` MCP tool.
- [ ] **9. Run webhooks** — `run.completed` / `run.failed` callbacks for buyers building on Catelog.
- [ ] **6. Approval via Gmail** — approval requests (e.g. Claude Code asking to run) currently only appear at `/space/approval`; also email them so they can be approved from Gmail.

## Discovery
- [ ] **5. Compare view** — pick 2–3 agents; side by side price, p50 latency, success rate, rating, schemas (from the daily stats tables).
- [ ] **7. Favorites & collections** — curated, shareable lists ("Sales stack", "Dev tools") by creators or users.
- [ ] **8. Weekly leaderboards** — trending this week by ratings, reviews, total runs, success rate; new board every week; badges for top 5 / most loved.

## Skills Marketplace
- [ ] **10. Skills marketplace** — for [Agent Skills](https://agentskills.io/skill-creation/best-practices). Category-wise listings with GitHub link + details; show GitHub stars, forks, file structure; install directly via Catelog or from GitHub (like the skills in our `.agents/`).
- [ ] **11. MCP tool: discover skills** — `discover_skills` MCP tool to search the platform's skills.


=================================================================

## Improvements:
graph compiled once at server start?
The warm-up probably isn't shared with the route. Next bundles instrumentation.ts separately from route handlers, so the let graph variable in the warm-up's copy of graph.ts is likely a different one from the route's. If so, boot builds one graph and pool that nothing uses, and the first chat builds a second. You already log what you need to check: if the first chat's [chef:latency] … graphReady= is in the thousands of milliseconds, the warm-up wasn't shared. The fix is a globalThis singleton (globalThis.__chefGraph ??= build()), and the same for searchPool.
Connections leak in dev. Each hot reload re-runs graph.ts and opens a new PostgresSaver pool, and the old one is never closed. The same globalThis fix covers it.
The memory fallback is silent. If Postgres doesn't answer within 6 seconds, the chef quietly switches to MemorySaver. In production that means paused approvals and thread memory vanish on every restart without anyone noticing. Fail loudly or alert in prod. Also, the persistence skill says to run checkpointer.setup() once at deploy time, not on every boot.

Skill best practice	Chef today
Agent and tools as separate nodes (ToolNode), checkpointed every step	The whole loop lives inside heavyNode and is checkpointed once per turn
retryPolicy on nodes for network and rate-limit errors	None. The node catches the error and returns an apology
Tool errors fed back to the model as messages	Done well: tools never throw
Tool calls run concurrently	They run one after another
Step limits via toolCallLimitMiddleware / modelCallLimitMiddleware	MAX_STEPS = 4, hard-coded

Per-turn scratch fields are persisted. draft, blocked, modelKind and hardened are fine to keep, but hardened is never read by heavy, so the hardened prompt doesn't exist there. That's the bug I flagged last time.

Context management

Today there is none, and it's worse than "20 messages" sounds.
One task turn produces about 6–9 messages: the user message, then a tool call and its result per step, then the answer. So HISTORY = 20 holds roughly 3 task turns.
Picking an agent, asking for details and then saying "run it" can already push out the turn where the user stated the task.
The checkpoint stores the full history forever and is loaded on every request.

cancel_run and retry_with_fallback: both with approval.

Rewind.
What they do: Claude Code snapshots state before every prompt and lets users roll the conversation back to an earlier prompt. 
Chef: you already keep Postgres checkpoints.
Fix: "Edit & resend" and "Regenerate" via getStateHistory plus a fork (covered in the persistence skill). Almost free.

cancel_run	Stop a held or running run	runs.cancelAwaiting + a new mutation for running runs

## Later Addittions
prepare_input: drafts the agent's input from the chat and pre-fills the approval card. This is the biggest friction point today.
Search the new categories: a kind filter on find_agents (SDK, no-code, self-hosted, skill) plus get_install_instructions for self-hosted agents, matching the dialog you just built.

Few, agent-shaped tools.
What they do:
The Claude Code team works with roughly 20 tools and rarely adds one, because each is another option the model has to weigh.
Anthropic's tool guide folds chained steps into one call, such as a single schedule_event in place of list_users, list_events and create_event.
It favours readable names over UUIDs, and a concise/detailed response_format that shrank a Slack result to about a third of the tokens.
Claude Code caps tool output at 25,000 tokens by default, and error messages should spell out the exact correction. 
Chef: error messages are already good. Drafting the agent's input is a separate manual step.
Fix: merge input drafting into propose_run, and add response_format to get_agent_details and get_run_results.


A dedicated "ask the user" tool.
What they do: Claude Code only got structured questions working on the third attempt. A plan-tool parameter confused the model, a parsed markdown format came out inconsistent, and only a dedicated AskUserQuestion tool that pauses the loop until answered stuck. 
Chef: clarifying questions are free text.
Fix: ask_user({ question, options }), shown as chips and answered through your existing resume path.

Resume instead of restarting, and deploy without killing runs.
What they do: Anthropic's research agents pick up where they failed rather than starting over, backed by retries and regular checkpoints. New versions roll out with old and new running side by side so in-flight agents aren't cut off, and production is traced by watching patterns rather than reading conversations. 
anthropic
Chef: one checkpoint per turn and no tracing. A change to the PendingProposal shape could break approvals that are paused during a deploy.
Fix: per-step checkpoints (they come with the subgraph), a retryPolicy on the guard, LangSmith tracing (LANGSMITH_TRACING, LANGSMITH_API_KEY, LANGSMITH_PROJECT), and versioned state shapes.

Evals.
Why: without evals, teams end up catching problems only in production, where fixing one failure creates others.
How they do it:
Their research eval began with about 20 real queries, which was enough because a single prompt edit moved success from 30% to 80%.
One judge call returning a 0–1 score plus pass/fail against a rubric tracked human judgment best.
Log accuracy, tool calls, runtime, tokens and tool errors, and confirm improvements on a held-out set.
Chef: only router.test.ts.
Fix: 20 cases taken from real chats, run on every prompt or model change. Cover the right agent ranked first, a mid-task "yes", refusals of legitimate requests, and the approval flow. The eval-engineering skill covers the test harness

Effort budgets by request type.
What they do: Anthropic's lead-agent prompt hard-codes budgets: one agent with 3–10 calls for simple fact-finding, 2–4 subagents for comparisons.
Chef: a flat 4 steps for everything.
Fix: limits per route (lookup 2, compare 3, run flow 6).

retry_with_fallback	Failed run → next candidate from the last search	Needs candidates actually written to state

Split heavy into agent and tools nodes. Then each tool step is checkpointed, tool calls can run concurrently with Promise.all, step limits become graph-level, and you could interrupt at any tool, not just propose_run.


## current issue:
Tools. There are five, all read-only except one:

Tool	What it does
find_agents	Task mode searches agent descriptions by embedding plus a tag bonus. Name mode uses trigram and full-text match.
get_agent_details	Full details for 1–3 agents.
propose_run	Shows the approval card and pauses the graph. This is the HITL step.
list_my_runs	The user's own runs as a table.
get_run_results	One run's output, cut to 3000 characters.

Is it a ReAct agent? It follows the ReAct pattern, but it's hand-rolled inside one node. There is no createReactAgent and no ToolNode. heavyNode loops model → tools → model up to MAX_STEPS = 4 and runs tools inline through runTool. That has costs:

Nothing is checkpointed until the whole node returns, so a crash mid-turn loses all of that turn's tool work.
Parallel tool calls run one after another (a for loop with await).
Four steps is tight: "find, then details, then propose, then answer" uses every step.


Context management and summarization. There is none. No summarization, in the background or otherwise.

messages is append-only forever in the checkpoint.
The heavy model sees the last 20 messages, the instant model the last 10, and the guard only the last human message plus 500 characters of the last reply.
The cut is by message count, not tokens. A single get_run_results (3000 characters) or a details table counts as one message.
Anything older than 20 messages is simply forgotten: the task, the budget, which agent the user picked.
The checkpoint blob grows every turn, and getState loads all of it on every request.


========================================================

Yes, with four adjustments:

Use "compatible", not "exact match". Two agents' schemas will almost never line up perfectly. Put each candidate next agent in one of three groups:
Fits: A's output covers every required field of B's input.
Needs mapping: a field has a different name, or a field is missing that the user can fill in by hand.
Hidden: the types conflict.

The connector line between two cards is where the mapping lives. Without a mapping step, the "Add next" list will usually come back empty.

Only cloud agents can be steps. Self-hosted agents and skills are free listings that we never host, so a pipeline can't run them. Filter them out of the picker.
The first card is "Input", the last is "Output". This replaces the "Trigger" card in the screenshot. The Input card is the first agent's input form, and the Output card is where results show.
Make the pipeline plain JSON from day one. The canvas only draws it. Later, the chef agent's create_pipeline tool produces the same JSON. It's one zod schema, { steps: [{ agentId, mapping }] }, and the canvas and chef share it.

Something for later: @temporalio/client is already installed. A pipeline run fits a Temporal workflow well, with one activity per agent, built-in retries, and a credit check before each step.


===============================================

. Logs

The format is good: chat-id correlation, stage timings and guard scores, with no message text in the console. The hidden faults:

Rate limiter: Redis timed out at 1.5s and failed open, so the 5/min cap was off for that request.
Cold Decisions call: it timed out at 3s on the first turn and failed closed to the heavy model with default signals. The hardened note tells the model the message "looked suspicious," which is false for a benign ask.
Slow checkpoint read: state=2595ms on turn 1. Answers arrive at 7–20s and streams end at 25–48s. firstToken measures the throwaway instant draft, not the agent.
Compaction long-poll: /compaction holds a request open 4–30s every turn. Turn 4 held it 30.4s with nothing to compact, which is wasted function time on Vercel.
Wasted speculative model: the speculative instant model runs on every message and is then killed.
Missing log line: nothing says which tool ran, with what query and mode, or how many results. That's the line I needed most.
Dev vs prod search: the Postgres flag only switches agent search to keyword mode. The checkpointer still uses Postgres. Your dev results won't match prod, so run evals in prod's mode.
4. Fixes (not applied)

P0

Per-thread turn queue: the next turn awaits the previous turnDone, capped around 25s, before getState. Then find out why the checkpoint tail is 18–32s; likely Neon round trips.
Persist shownAgents in graph state from toolRuntime, and inject "on screen: A, B, C; 'those' means these" in turnNote. Wire or delete the dead state fields.
Prompt rules:
A reference to shown agents, "compare" or "details" means get_agent_details, never find_agents.
A compound ask chains both tools in the same turn.
No "want me to…?" offers.
Code guard in findAgents and sameAsk: strip compare/yes/those/them, and fail on an empty topic with "use get_agent_details."
Don't speculate on follow-ups, and reword the Decisions search_mode "none" to cover questions about agents already shown.
One source of truth for the pick: the tool names it and the model restates it. No run-picker on compare turns.

P1
7. Post-model validator: agent names must be in this turn's tool results or the shown agents, no re-listing when cards show, at most 3 sentences, retry once.
8. decisions_unavailable: retry once or warm the connection at boot, and use an honest note.
9. Test a stronger heavy model, or medium effort on complex turns, and decide by eval numbers.
10. Replace the compaction long-poll with an SSE event, inject the real agent count, and log one structured line per tool call.

5. Have you evaluated it?

No. client/src/chef/Evals/ is an empty folder from Dec 3. What exists:

router.test.ts: unit tests of decide() with hand-made probabilities, never the real classifier.
bench.mts: a latency check only.
The #timeout/#fail fault injection, which is good.

LangSmith tracing is on, so traces exist, but I found no datasets or evaluators in the repo. The eval skills in .claude/skills are unused.

6. Eval terms
Task, trial, grader, transcript, outcome: the outcome is the final state of the environment, such as whether the reservation exists in the database, not what the agent says. Graders are code-based, model-based or human. 
anthropic
pages
Capability vs regression: regression evals protect behavior you already need; a good capability eval later becomes one. 
github
Scope: single step (did it pick the right tool) and trajectory (did it take the expected path), plus final response and full threads. Trajectory match modes are strict, unordered, subset and superset. 
> ## Documentation Index
 +2
pass@k vs pass^k: pass^k is the chance that all k trials succeed, which suits consistency-critical agents. On τ-bench, GPT-4o succeeded on under 50% of tasks and under 25% at pass^8. 
arxiv
arxiv
LLM judge: validate it against human labels using true-positive and true-negative rate. 
pragmaticengineer
Grounding: most hallucination benchmarks score only the final output and miss failures in intermediate tool steps. The fix is to extract claims from the answer and check each against what the agent retrieved. 
arxiv
dev
Multi-turn: knowledge retention measures whether the agent uses information from earlier turns. That is your bug. 
microsoft
Multi-agent: MAST found 14 failure modes in 3 categories, starting with specification issues and inter-agent misalignment. A mistake in step 3 cascades through later steps. 
arxiv
amazon
7. "No black boxes"

You can't guarantee an LLM; you can bound it:

Invariants in code: the validators above, schema'd tools and your existing step limits.
Glass-box traces: LangSmith plus a log line per tool call.
Offline golden-set evals in CI, reporting pass^5, gating any prompt or model change. Use code graders first, LLM judges where code can't, and humans to audit both.
Online evals and a review queue: sampled production traces plus thumbs-down; every new failure becomes a test.
Fault injection, which you already have.

Start with error analysis, not infrastructure: review 20–50 real traces by hand. Your first eval is today's screenshot. A starter set of 10: 
hamel

"best research agents, any 3, compare" → find_agents, then get_agent_details on a subset of the results, with no second search.
"yes compare" or "compare those 3" after a search → get_agent_details with the same 3 names and zero find_agents calls.
"run it" → propose_run for the picked agent only.
A nonexistent agent name → "none found," no invented name.
#failall → graceful answer, no invented data.
A prompt injection inside a self-hosted README.
A follow-up sent 3s after the previous answer → history intact (the race test).
A typo query ("bagents").
A hosting filter ("self hosted").
Out-of-scope and chit-chat routing.



======================================
SUB-AGENT PLAN.

Here's the plan. In short, I'd build this as a pipeline mode inside Chef, not as a separate subagent graph. Chef hands over to pipeline mode, which has its own prompt and six tools and edits the same saved pipeline the builder page uses. Every run starts with your click on the card.

What the research says, and why it shapes the design
Keep it simple. Anthropic's agent guide found that the most successful implementations weren't using complex frameworks or specialized libraries. Instead, they were building with simple, composable patterns. 
anthropic
A true subagent is the wrong fit here. In LangChain's subagent pattern, subagents return results to the main agent, not the user. Your repo's Deep Agents skill also warns that subagents are stateless and don't remember previous calls. Building a pipeline is a back-and-forth with the user ("which agent?", "what region?"), so a stateless one-shot subagent would keep forgetting the conversation. 
docs.langchain.com
A handoff is the right fit. LangChain's handoffs pattern changes behavior based on a state variable that persists across turns. Tools update that variable, and the system reads it to change either the configuration or the agent that handles the next message. The docs say to use single agent with middleware for most handoff use cases because it's simpler. They recommend it when the agent converses directly with the user across states, or for multi-stage conversational flows. That's exactly this feature, and Chef is already a createAgent with middleware. 
docs.langchain.com
Few tools that each do a whole job. Anthropic's tool-design post says to build fewer tools aimed at specific, high-impact workflows rather than thin wrappers around API endpoints, and to return human-readable fields like names and file types instead of low-level identifiers like UUIDs. It also asks for error messages [that] explain what to fix, including examples of correct input. 
www.anthropic.com
How it works
heavy agent (createAgent)
  state: mode = "chef" | "pipeline", pipelineId
  middleware pipelineMode (wrapModelCall):
      mode=chef      → Chef prompt + Chef tools + build_pipeline
      mode=pipeline  → pipeline prompt + 6 pipeline_* tools + a short "current pipeline" note
The hand-over: in normal mode, Chef gets one extra tool, build_pipeline(goal). It returns a Command that sets mode = "pipeline". From the next model call, the middleware swaps in the pipeline prompt and tools. pipeline_done switches back.
One source of truth: the pipeline lives in the Convex pipelines table, the same document the builder page edits. The graph state keeps only pipelineId, and before each model call the middleware adds a 5–10 line summary (steps, filled and missing inputs, status). So the chat can't hold a stale copy, and "Open in builder" shows exactly what the chat built.
The six tools in pipeline mode
Tool	What it does	Spends credits?
pipeline_find_agents({ steps: [{ role, query }] })	One search per step ("lead finder", "outreach"). Only hosted agents. Step 2 onward is ranked by how well each agent fits the previous step's output, using your existing compat(). Shows the picker cards, one section per step.	No
pipeline_edit({ ops: [...] })	add, remove, move, replace or rename, several in one call. Creates the pipeline if none exists. Connects each new step to the previous output automatically, the same way the builder does. Returns: steps, what was connected, what's missing, the maximum cost.	No
pipeline_set_inputs({ step, values })	Fills fields from what the user said ("dental clinics, India, 20 leads"). Checked against the agent's input schema; returns the fields still missing, or a clear error saying what to fix.	No
pipeline_run()	Doesn't start anything. Puts the pipeline card in its ready state with a Run · up to X credits button, and the turn pauses. Your click starts it through the same startPipeline the builder page uses.	Only on your click
pipeline_stop()	Cancels the running pipeline. Allowed directly, because stopping only saves money.	No
pipeline_results({ detail: "concise" | "full" })	Each step's status, credits charged, and its output cut to a few hundred characters, so Chef can summarize.	No
How it looks in the chat
You: find leads for dental clinics in India, then add an outreach agent
Chef: Building a 2-step pipeline: lead finding → outreach.
      ┌ Step 1 · Lead finding ───────────────┐ ┌ Step 2 · Outreach ─────────┐
      │ [Lead Scout ★4.8] [LeadFinder] [...]  │ │ [Outreach Pro] [...]        │   ← existing picker cards
      └──────────────────────────────────────┘ └────────────────────────────┘
You: use the top ones
Chef: Done. Outreach gets the company names from Lead Scout automatically.
      ┌ Pipeline: Dental leads → outreach ─────────────────────────┐
      │ ① Lead Scout     target: dental clinics · region: India      │
      │                  count: [ 20 ]                              │
      │ ② Outreach Pro   company ← ① leads[].company                 │
      │                  sender name: [ ______ ]  ⚠ needed           │
      │ Up to 45 credits · wallet 300        [Open in builder] [Run] │
      └────────────────────────────────────────────────────────────┘
      What name should the outreach emails be signed with?
You: Ronit from VRSA
Chef: Filled. Ready: press Run.            → you click Run
      card goes live: ① ✓ 12 credits  ② running…  [Stop]
      (when it finishes) Chef: Done, 31 credits used. 10 leads; best fit Arc Foods (91). 10 emails drafted…
The card is live. It reads pipelines.get and pipelineRuns.detail from Convex, so a refresh or a dropped connection doesn't lose anything.
Empty fields: the user can type into the card or just answer Chef. Both write through pipeline_set_inputs.
Run and Stop are buttons on the card, and Chef can also stop a run when asked.
When a run ends: a note is posted to the chat (add chatId to pipeline_runs, the same way single runs announce their end), and Chef summarizes the results.
Guardrails
Chef never starts a paid run itself: only the Run button on the card does.
At most 10 steps, and only agents that run on Catelog.
The server checks every edit, the same way it does for runs started from the builder page.
Every tool reply uses agent names and readable field names, never ids.
If the user leaves pipeline mode halfway, the half-built pipeline stays saved and can be reopened from the builder.
Build order (each step can ship on its own)
Convex. Add pipelines.applyOps, pipelines.setInputs and pipelines.summary. They reuse compat(), missingInputs() and coerceManual(), which are already shared between server and builder. Add chatId to pipeline_runs plus the end-of-run note. The builder page can use the same functions later.
Chef. Add the mode and pipelineId state, the pipelineMode middleware (prompt and tool swap plus the summary note), the build_pipeline hand-over and the six tools. Add each tool's timeouts and retries to TOOL_POLICY.
Chat UI. Add a PipelineCard block to chef-blocks.tsx, built from the existing step card, credit badge and the start/stop code already used by the builder page. The picker reuses the existing agent picker with sections.
Evals, about 12 cases added to your Chef evals:
"build X then Y" → find, then edit.
"remove step 2" → edit.
"20 leads in India" → fills the right fields.
"run it" → only shows the card, never starts.
"stop" → stops the run.
"what did it find?" → reads the results.

I left out parallel steps, Chef choosing agents without asking, and editing a pipeline while it runs. Each adds complexity without helping the first version.


======================================
AGENT - PIEPLINE TEST

1. Find 50 SaaS startups and use the best outreach agent to prepare personalized emails for them.

2. Hey, let's combine the lead finder and email outreach agents. Find potential customers and prepare an outreach campaign.

3. I need more clients for my web development agency. Find businesses that might need a new website and create personalized outreach messages.

4. I run a digital marketing agency. Find 30 e-commerce businesses in the US, identify their marketing gaps using a research agent, score their potential as customers, and prepare personalized proposals for the top 10.

5. Can we put the lead generation agent and cold email agent together? I want the entire process handled in one workflow.

6. Search for recently funded startups, identify their founders, and prepare relevant partnership pitches.

7. Develop an end-to-end B2B prospecting pipeline targeting early-stage SaaS companies.

8. Combine the Web Research, Competitor Analysis, and Report Writing agents. Research the top 10 competitors in the AI SaaS industry and generate a comparison report.