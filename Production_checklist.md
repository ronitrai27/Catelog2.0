# Production checklist: Chef

Load tested on 15 Dec 2026, on one laptop, with fake AI. No real AI tokens were used.
Test code lives on the branch `test/chef-load` (folder `R:\Catelog2-loadtest`). Never merge that branch.

## Answer in one line

One Chef server handled **100 users at once with no errors**. At **300 it broke**, because of database connections, not because of AI or Convex.

## Done

- [x] **Chat lock in Redis.** Two servers can no longer answer the same chat together. 60 of 60 double-sends had exactly one winner. If Redis is down, the lock works per server.
- [x] **Search was broken in production builds.** Every search failed under `next start`, while `next dev` worked. Found by this test and fixed (`client/src/chef/shared-storage.ts`).
- [x] **Daily cleanup of Chef's memory.** Chats idle for 1 day keep only their newest saved state. It removed 87% of saved steps in the test, and all 150 chats checked read the same afterwards.
- [x] **Daily cleanup in Convex.** Live run events and answered MCP requests are deleted after 30 days. Chats, runs, outputs and money records are never deleted.

### Before you deploy

- [ ] Set `CRON_SECRET` in the app's environment. Without it the cleanup route refuses every call.
- [ ] On Vercel, `client/vercel.json` runs the cleanup at 21:30 UTC (3:00 am IST). On any other host, call `GET /api/cron/chef-cleanup` once a day with `Authorization: Bearer <CRON_SECRET>`.
- [ ] Set the Upstash Redis variables. The lock and the rate limit both need them.

## Test results

Each user sends 2 messages, a mix of greetings and agent searches.

| Test | Servers | Good answers | First word, typical | First word, slowest 5% | Memory lost |
|---|---|---|---|---|---|
| 100 users in 1 second | 1 | **100%** | 4.9 s | 7.6 s | 0 of 200 |
| 300 users in 1 second | 1 | **74%** | 12.1 s | 20.0 s | **465 of 588** |
| 1,000 users in 1 second | 1 | **49%** | 54.5 s | 69.8 s | **1,455 of 1,582** |
| 300 users over 60 seconds | 1 | 77% | 19.8 s | 49.1 s | 472 of 570 |
| 100 users double-sending | 2 | 99% | 9.5 s | 26.5 s | 128 of 300 |

"Memory lost" means the user got an answer, but Chef's memory of it was not in Postgres.

The last two tests ran soon after the 1,000-user test on the same servers, so they are probably worse than a fresh server would be.

## What failed and why

| Part | Result |
|---|---|
| **Postgres connections** | **First to fail.** Each server has 10 for Chef's memory. Requests waited 6 s, gave up, and Chef used temporary memory instead. |
| **App server** | Second. One message needs about 36 database transactions and 160 rows, and the server froze for up to 4.5 s. Memory reached 1.2 GB. |
| **Guard** | The safety check has 3 s. On a frozen server it ran out of time, so 598 messages got "I couldn't check your message". |
| **New connections** | 418 were refused or dropped at 1,000 users. Windows and the laptop are part of this. |
| **Redis lock** | Right when calm. Under overload it stopped waiting for Redis, and 46 of 300 double-sends did not have exactly one winner. |
| **Convex** | Did not fail: all 1,000 chats were saved. This was a local Convex, so your cloud plan's limits are untested. |
| **Postgres itself** | Did not fail. It was never given more than 26 connections. |

## Fix next, in this order

1. [x] **Never lose memory silently.** `FALLBACK_TEMPORARY_MEMORY=false` (the default in production): Chef tries again, then says "Chef is busy, please try again".
2. [x] **Limit chats per server.** `CHEF_MAX_CHATS_PER_SERVER=100`: the next user gets "Server is busy, please try again". Covered by unit tests. The load test with it was stopped early, so retest before launch and lower the number if "Chef is busy" errors appear.
3. [ ] **Write less per message.** 36 transactions is too many. Save once at the end of a turn where nothing needs approval, and write logs in batches.
4. [ ] **Connection pooler** (Neon pooled URL or PgBouncer), then raise the pool from 10 to about 25 per server and measure again.
5. [ ] **Stop reading every agent.** `listForIndex`, `listForSearch` and `listFeatured` load the whole catalogue. Known from the code, not load tested.
6. [ ] **Run several servers** behind a load balancer, and retest.
7. [ ] **Audit and token logs** grow forever by design, since they hold costs. Split them by month and move old months to cheap storage.

## Not tested

- Real OpenAI speed and limits (5,000 requests and 2M tokens a minute per model on this account).
- Convex cloud limits, real network delay, the Postgres agent search (the test used the Convex fallback), agent runs and Temporal.
- A fresh server between 100 and 300 users, so the exact limit is somewhere in that range.

## 1 million messages a day

About 12 a second on average and 60 at peak. At about 12 s per answer, that is around 700 open chats.

| | Today | After the fixes |
|---|---|---|
| Servers | 1 handles about 100 | 7 to 10, plus spare |
| Database transactions at peak | about 2,200 a second | under 600, if cut to 10 per message |
| Database | Direct connections | Pooler in front of one main database |

These are calculations from the test numbers, not a test at that size.

## Interview answer

> I load tested it with fake AI so I could find my own system's limit. One server handled 100 users at once. At 300 it failed, and the cause wasn't the model. It was 10 database connections per server and about 36 transactions per message. When the pool ran out, a fallback quietly saved chats to temporary memory, so users got answers but the agent forgot them.
>
> The test also caught a bug that only exists in production builds: the startup code and the chat route each had their own copy of the request context, so every search failed.
>
> To reach a million a day I'd keep servers stateless, with locks in Redis. I'd limit chats per server, cut writes per message, put a pooler in front of Postgres, and add servers. Then I'd test again, because the next bottleneck will be somewhere else.

Say what is done and what is planned: the lock, the cleanup and the search fix are done. The rest is the plan.

## Run the test again

From `R:\Catelog2-loadtest\client`, see `loadtest/README.md`.
