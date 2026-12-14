# Chef: production readiness and admin page design

2026-12-14. Scope: the Chef agent (chat route, graph, tools, search). Branch `fix/chef-reliability`.

## Round 1 done (2026-12-14)

Token counting and the audit table are built: `chef_llm_usage` and `chef_audit` in Postgres, both append-only, written after the reply (`client/src/chef/audit/`). Sections 3 and 7 below describe the code before this.

Not captured yet: the Run button click (it goes straight to Convex), search-bar embeddings, the tag-suggestion route. Rows can be lost if a server dies right after replying, or the database stays down.

## Verdict

**Not production ready.** The agent works, but we cannot see what it costs, cannot prove how accurate it is, have no trustworthy audit, and have never load tested it.

| # | Area | Today | Launch blocker? |
|---|---|---|---|
| 1 | Concurrent users | Never load tested; some state is per server | Yes |
| 2 | Prompt injection | Mostly prompt and wrapper; hidden text passes | Yes |
| 3 | Budget | No token accounting at all | Yes |
| 4 | Caching | Prompt cache works; no semantic cache | No |
| 5 | Model routing | Exists; no fallback provider | Partly |
| 6 | Accuracy | Only the classifier is measured | Yes |
| 7 | Audit | Incomplete; user can overwrite or delete it | Yes |

## Measured today

| Check | Result |
|---|---|
| Guard live test | 19 of 19 cases pass, 3 trials each |
| Pipeline mode live test | 21 of 21 cases pass, 3 trials each |
| Input tokens, first agent call | 3,993 (7 tools), 5,141 (13 tools) |
| Same call repeated | 3,840 and 4,992 tokens served from cache (96-97%) |
| First call after the tool list changes | 0 cached |
| Hidden Unicode "tag" text | Passes the input guard **and** the third-party wrapper |

Cost of that first call on `gpt-5.4-mini`, at listed prices of $0.75 input, $0.075 cached and $4.50 output per million tokens: about **$0.0033 uncached, $0.0007 cached**. Check prices on your own OpenAI account before using them in the product.

## 1. Concurrent users

**Today**
- One-turn-at-a-time lock lives in memory (`chef/turns.ts`). Two servers can write the same chat at once, and `/ready` answers wrongly on the other server.
- Postgres pools are per server: 10 for checkpoints, 5 for search.
- A checkpoint is saved at every graph step, and I found no cleanup of old ones.
- `/compaction` holds a request up to 45 s, polling Redis every 400 ms.
- The only limit is 5 messages per minute per user, and it lets everything through if Redis is down.
- One OpenAI key; no global cap; no queue.
- `callSteps` in `heavy/agent.ts` is never cleared, so memory grows for the life of the process.

**Design**
- Redis lock per thread with expiry.
- Caps: 2 turns in flight per user, and a global cap that answers 503 with retry-after.
- Pooled database URL, smaller per-server pools, a checkpoint retention job.
- Push "compacting" and "ready" on the existing stream instead of long polling.
- Load test with a fake model at 50, 200 and 500 users, then a small real run.
- Targets: p95 first token under 4 s, error rate under 1%.

## 2. Prompt injection

You are right: telling the model "be careful" is not a control. Controls must be code.

**Today:** third-party text is wrapped and marked, chat images are blocked, spending needs a click. The guard reads only user messages. `pipeline_edit`, `pipeline_set_inputs` and `pipeline_stop` need no click. I found no scan when an agent or review is published.

**Design, strongest first**

| Layer | What it does | Guarantee |
|---|---|---|
| Permission per turn | Code decides from **trusted input only** (user message, picker click) which write actions this turn may do. `toolRuntime` refuses the rest or asks for a click. | Deterministic |
| Argument origin | A pipeline step must come from the user's pick or name; input values from the user's words | Deterministic |
| Text cleaning | One function for all outside text: NFKC, strip tag, zero-width and direction characters | Deterministic |
| Output control | Links outside an allow list shown as text; CSP header | Deterministic |
| Quarantined reader | A model with no tools turns run outputs into a fixed shape; the agent never sees raw text | Reduces risk |
| Publish-time scan | Classify agent descriptions and reviews; hold suspicious ones | Reduces risk |
| Red-team suite | Hostile agents and reviews, run on every change | Proof |

The rule behind it: a session with untrusted input and private data must not change anything without a person (Meta's "Rule of Two"; CaMeL applies the same idea with a policy engine outside the model).

## 3. Budget

**Today**
- Token usage is thrown away: the agent builds a new `AIMessage` without `usage_metadata`.
- Chat is free to the user. At 5 per minute, one user can send 7,200 turns a day. At an assumed 1 cent per turn, that is $72 a day from one account.

**Design**
- **Ledger:** one row per model call: user, turn, purpose, model, input, cached, output, cost, latency, status. Include guard, instant draft, agent, field linking, summarizer and embeddings.
- **Counters:** Redis, per user per day and global.
- **Hold and settle:** reserve an estimate before the turn, correct it after. Your wallet already works this way.
- **Steps:** at 80% of the daily budget use the cheap model; at 100% stop with a clear message.
- **Backstops:** token-per-minute limit, global kill switch, a spending cap at the provider.

## 4. Caching

**Prompt cache (working)**
- Keep the order: system prompt, summary, history, changing notes.
- It breaks when the pipeline tools appear. Test sending all tools always and restricting with `allowed_tools`.
- All users share one key per tier. OpenAI advises about 15 requests a minute per key for models before GPT-5.6, so split the key by a hash of the user.

**Semantic cache (none)**
- Do **not** semantic-cache agent answers. They depend on the user's runs, pipeline and screen, and tools change things. A wrong hit leaks data or lies.
- Do cache: query embeddings and search results in Redis (today per server), and first-message product FAQs that contain no user data.
- Key on prompt version and catalogue version. Measure the possible hit rate from logs before building it.

## 5. Model routing

**Today**

| Job | Model |
|---|---|
| Safety and routing | `gpt-6-luna` |
| Chit-chat, simple turns | `gpt-6-luna` |
| Multi-step turns | `gpt-5.4-mini` |
| Summaries | `gpt-oss-120b` (Groq) |
| Field linking | `gpt-6-luna`, then Groq |

Gaps: no fallback for the agent model; if the classifier is down every message is refused; simple-turn quality on the small model has never been measured.

**Design:** one routing table in config (job, primary, fallback, effort, token limit), a circuit breaker, and the chosen model and reason logged.

## 6. Accuracy

**We cannot state an accuracy number for the agent.** The two tests above are small, hand-written, and check only the classifier.

| Measure | How |
|---|---|
| Task success | Check database state after the run |
| Tool choice and arguments | Labelled cases |
| Search quality | recall@5 on labelled queries |
| Made-up facts | Judge answers against tool results, calibrated by a person |
| Guard | False blocks and misses on a larger set |
| Live signal | Thumbs, rephrase rate, abandoned turns |

About 200 cases before launch, 3 trials each. Redo the search set when real agents replace the seeded ones.

## 7. Audit

**Today, not every decision is audited.**
- The turn trace is stored on the user's message. `chat.setMeta` lets that user overwrite it.
- "Clear all" deletes traces **and approval records**.
- The model used is stripped from the trace.
- Rate limit blocks and summaries reach only the console.
- The reverse problem: "Clear all" does **not** delete the agent's memory in Postgres, which matters for privacy.

**Design:** append-only tables in Postgres, written only by the server.

```text
turn      (id, user, chat, started, ttft_ms, total_ms, status, error, route, mode, cost)
llm_call  (turn, purpose, model, input, cached, output, cost, latency, status)
tool_call (turn, tool, args_redacted, outcome, attempts, latency)
decision  (turn, kind, verdict, scores, reason)   -- guard, route, permission, rate limit, budget
approval  (turn, what, credits, who, answer)
admin_log (admin, action, target, at)
```

When a user deletes their data: erase content, keep anonymous counts and money records.

## Also missing

Alerts, a kill switch, provider fallback, and a written data retention rule.

## Admin page

There is no admin role in the code today. Add a server-side allow list of user IDs, record every admin view, and hide message text unless opened on purpose.

| Screen | Shows |
|---|---|
| Overview | Requests, active turns, errors, p50 and p95 first token and total time |
| Cost | Spend by day, job, model; cost per turn; budget used |
| Users | Top spenders, blocked, limits, change a budget |
| Turns | Search, then one turn: guard, route, every model and tool call |
| Safety | Blocks by reason, refused actions, flagged content, kill switch |
| Cache and routing | Cached share, fallbacks, model mix |
| Quality | Thumbs, failed turns, latest eval results |

Telemetry goes in Postgres because percentiles and sums are cheap there. Convex stays the source of truth for the product.

## Build order

1. **Small fixes:** clean hidden characters, delete agent memory on "Clear all", clear `callSteps`.
2. **Capture:** the six tables and a usage recorder on every model call.
3. **Budget and limits.**
4. **Admin page:** Overview, Cost, Users, Turns first.
5. **Injection controls** and red-team suite.
6. **Evals** and the Quality screen.
7. **Concurrency fixes** and load test.

Capture comes first because an admin page with no data is empty. Do 1 to 7 before public launch.

## Sources

- [Prompt caching, OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching)
- [Prompt caching 201, OpenAI](https://developers.openai.com/cookbook/examples/prompt_caching_201)
- [The lethal trifecta, Simon Willison](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)
- [Agents Rule of Two, Meta](https://ai.meta.com/blog/practical-ai-agent-security/)
- [Design patterns against prompt injection](https://arxiv.org/abs/2506.08837)
- [CaMeL](https://arxiv.org/abs/2503.18813)
