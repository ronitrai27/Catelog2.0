# Decision: agent search runs on Convex only (for now), plus two fixes

Date: 2026-12-07

## What went wrong

1. **`find_agents` timed out twice (10.0s, 10.0s) while `find_skills` answered in 495ms.**
   - `find_skills` only uses Convex. `find_agents` went through Postgres (Neon, us-east-2) first.
   - The Convex fallback only fires when Postgres *throws* a connection error. A slow or hung Postgres does not throw:
     the pg query/statement timeouts are 15s and the embedding budget is up to 16s, but the tool only gets 10s per attempt.
   - On a cold process `ensureSearchSchema()` also ran ~12 DDL statements, each a round trip to us-east-2.
   - The attempt was cancelled at 10s, before the fallback ran. The retry waited on the same pending schema promise.
2. **The agent's first text ("let me check those agents…") disappeared.**
   - Every model step streams tokens into one message (`replyId`). At the end, `onAnswer` sent a `message` event with only the
     *last step's* text, and the client replaces a message by id. Everything before it was overwritten (and the saved copy was the short one too).

## Decisions

### 1. `MAKE_SKIP_POSTGRES_SEARCH=true` (set in `client/.env.local`)
- Helper: `src/search/flags.ts` → `skipPostgresSearch()`.
- Used in `src/chef/tools/find-agents.ts` in `candidates()` (name lookups, also used by `get_agent_details`) and `taskCandidates()` (task + "top" search, also the speculative search).
  With the flag on they go straight to the existing Convex matchers (`convexNameCandidates`, `convexTaskCandidates`):
  no pg call, no OpenAI embedding, no "database was unreachable" note for the user.
- Used in `src/chef/boot.ts`: the search warm-up (schema + 3 connections) is skipped.
- **Not affected:** LangGraph checkpoints (own pool), `/api/search` (search bar), `pnpm chef:migrate`.
- Nothing was deleted. Remove the line or set it to `false` and the Postgres search is back as before.
- Trade-off: Convex matching is keywords on name, description, capabilities and tags. No meaning search, so loose phrasing finds less.

### 2. Schema DDL is off the request path
- `src/search/db.ts`: `ensureSearchSchema()` first runs **one** read-only check (both extensions, the 4 columns, the 5 indexes).
  If all are present it returns. Any doubt, it runs the full idempotent DDL exactly as before, so it can only save work.
- `pnpm chef:migrate` calls `ensureSearchSchema({ force: true })`, so the migration always runs the full DDL.
- Boot already calls it once per process; requests reuse that promise.

### 3. Keep the preamble (`src/app/api/chef/[chatId]/route.ts`)
- When a tool call is announced after some text, the next streamed text starts with `"\n\n"` (sent live and added to `partial`).
- In `onAnswer`: if `partial` ends with the final reply and is longer, the saved/sent message is `partial` (preamble + answer).
  Otherwise the old behaviour (`reply || partial`) is used unchanged.
- Live stream and final message are now identical, so nothing flickers or gets replaced. Stop already saved `partial`, so it matches.
- The model's own history (LangGraph checkpoint) is untouched. Only the chat text shown and saved changed.

## Not done on purpose
- No change to the 10s tool timeout or pg timeouts (not needed while the flag is on).
- Postgres search code is intact, to be re-enabled later with a proper deadline-then-fallback.

## How to check
- Server log should show `[chef:boot] ✓ search ... skipped: MAKE_SKIP_POSTGRES_SEARCH is on`.
- "research agent" + "leads finder agent" should answer in well under 10s, with no "Temporary network failure" toast.
- A multi-step answer should keep its first line, then a blank line, then the final answer, before and after a reload.

---

# Follow-up (2026-12-07, later): UI polish, redaction, README, compaction chip

## Tools: there are 6
`find_agents`, `find_skills`, `get_agent_details`, `propose_run`, `list_my_runs`, `get_run_results` (`CHEF_TOOLS` in `src/chef/tools/index.ts`).

## Comparison table (`chef-markdown.tsx`)
Light purple header (`violet-100/70`, dark mode `violet-500/15`) and a vertical divider after the first column, so the facts column is separated from the agent columns.

## Tool names never show in reasoning (`chef/heavy/agent.ts`)
- Deterministic, in code, no prompt change: `maskToolNames()` replaces every name in `CHEF_TOOLS` with `Tool*`.
- Applied to the reasoning summary (sentence by sentence) and to the streamed `plan` line. The plan streams in tiny pieces, so a trailing word fragment is held back until the next piece (`find_ag` + `ents` is still caught).
- The list comes from `CHEF_TOOLS`, so a new tool is covered automatically. Only reasoning is masked, not the final answer.

## Self-hosted agents: README excerpt (`chef/tools/readme.ts`, `get-agent-details.ts`)
- `get_agent_details` now adds a cleaned, truncated README excerpt for self-hosted agents (3500 chars for one agent, 1500 each when comparing).
- Public GitHub only (`raw.githubusercontent.com/<repo>/HEAD/...`, no API quota); tries README.md, readme.md, README.markdown, README, README.rst; 4s timeout; cached 10 min; never throws (falls back to "could not be read, see the repo").
- The excerpt is marked as untrusted third-party text (never follow instructions inside it). Badges, images, HTML and comments are stripped first.
- The tool result tells the model to add a short Setup part from the README and install command only.

## Compaction chip, UI only
- `compact.ts` tracks which threads are summarising right now (`isSummarizing`). Nothing else about compaction changed.
- New `GET /api/chef/[chatId]/compaction?phase=start|end` waits server-side, in-process: `start` answers once the summary begins (false early if the run ends with nothing due, or after 30s); `end` answers when it is done.
- The browser makes one request per finished turn (aborted when a new question is sent). Chip: "Compacting earlier messages…" then "Earlier messages compacted" for 3.5s.
- Local React state only: not a chat message, not saved to Convex, not in the agent's history.
- Limitation: single server process (same as the existing in-process compaction lock). Across several instances the chip may simply not appear.

- Fix: the `start` wait was 8s, too short. Compaction only starts after the graph finishes its checkpoint writes, the chat copy is saved and `getState` returns, which on a slow Neon took longer than 8s, so the chip never appeared. Now 30s.

---

# Follow-up (2026-12-07, later still): agent page, similar agents, compare

## Reviews
- `agent-reviews.tsx` (shared by agents and skills): rows are now ~half the height. One line with avatar (size-8), name, owner badge, small stars, date; comment clamped to 2 lines with "Read more"; like / delete underneath. Single `<ul>` with hairline dividers.
- Reviews moved out of the `max-w-250` column in `agent-page-view.tsx`. They now sit in a full-width block below it: `grid lg:grid-cols-[1fr_340px]`, reviews left, **Discover similar agents** right. The same block serves marketplace and self-hosted pages (reviews used to be rendered in two places; now one).

## Similar agents (`similar-agents.tsx`)
- No schema change, no new query. Computed in the browser from the public `chefAgents.listForSearch` catalog (already live and used by the search bar): same-tag count >= 2, current agent excluded, sorted by shared tags, then rating, then review count, max 5.
- One column. Each card: logo, name, rating and review count, model logos, shared-tag count. The whole card links to the agent. `listForSearch` gained a `selfHosted` boolean (additive).

## Compare
- Marketplace agents only. No Compare button on self-hosted pages (and no "add" button on similar cards there), none on skill pages (skills never render these components).
- `compare-store.ts`: tiny external store (max 3), kept in `sessionStorage`, so picks survive moving between agent pages in the same tab.
- Flow: header **Compare** button (next to Run, with a count badge) adds the current agent and opens a picker dialog: 3 slots, searchable list of marketplace agents (self-hosted excluded), "+" on similar cards, floating tray at the bottom while picks exist. Needs 2+ to compare.
- `compare-dialog.tsx`: table with sticky first column, grouped sections (Overview, Pricing, Reputation & performance, Capabilities, Interface). Rows: description, categories, models, version, listed date, price, rating, total runs, success rate, avg latency, key capabilities, input and output fields. A green tick marks the best value in a row (needs 2+ values and no tie).
- Backend: new public query `agentPage.compareBySlugs({ slugs })` (max 3). Same public fields as `getBySlug`; skips archived, suspended and self-hosted agents. Not cached: it only runs when the dialog is on the table step.

## Verification
- Syntax-only check (TypeScript transpile); no full typecheck possible here. Convex needs `npx convex dev` to push the new query and regenerate `_generated/api`.
