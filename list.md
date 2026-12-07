# Catelog 2.0 — Feature Roadmap

Status legend: `[ ]` todo · `[~]` in progress · `[x]` done
New: Amazon Bedrock Models inside LangGraph.

## Positioning — 3 listing types
- **Hosted Agents** — run on Catelog for credits. Same flow as today (gateway, workers, escrow). Uses the SDK.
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

===================================================

npx convex run demoSeed:remove