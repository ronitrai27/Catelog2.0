import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Root Convex Schema — Catelog App Tables
 *
 * BetterAuth component tables (user, session, account, verification, jwks)
 * are managed by the betterAuth component and do NOT live here.
 * They are registered via convex.config.ts → app.use(betterAuth).
 *
 * Security contract:
 *   creator_api_keys  → stores ONLY sha256(rawKey), never the raw key itself
 *   creator_public_keys → stores plaintext (safe to expose, read-only key)
 */
export default defineSchema({
  // ─── Publishable Key (one per creator workspace) ───────────────────
  creator_public_keys: defineTable({
    userId: v.string(), // BetterAuth subject ID
    publicKey: v.string(), // Full cat_pub_live_... key — safe to expose
    createdAt: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_publicKey", ["publicKey"]),

  // ─── X-Marketplace-Key (exactly one per creator) ──────────────
  // Sent by the marketplace in the X-Marketplace-Key header when it calls the creator's
  // low/no-code agent (e.g. an n8n webhook). Shown to the creator again on request.
  creator_auth_keys: defineTable({
    userId: v.string(),
    rawKey: v.string(),
    /** Display form, e.g. "mak_live_••••••••4b12" */
    previewKey: v.string(),
    createdAt: v.number(),
    expiresAt: v.optional(v.number()),
    rotatedAt: v.optional(v.number()),
  }).index("by_userId", ["userId"]),

  // ─── Secret API Keys (many per creator) ────────────────────────────
  creator_api_keys: defineTable({
    userId: v.string(), // BetterAuth subject ID
    /**
     * SHA-256 hex of the raw key.
     * Raw key is NEVER stored — generated and hashed inside a Convex action.
     */
    keyHash: v.string(),
    /** UI display suffix e.g. "cat_sec_live_••••4b12" */
    previewKey: v.string(),
    /**
     * RSA-OAEP copy of the key, sealed to the run worker's public key. Convex cannot read it back; only the
     * worker can open it, to sign requests to the creator's agents. Never shown to the creator again.
     */
    sealed: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.optional(v.number()),
    status: v.union(v.literal("active"), v.literal("revoked")),
    /** ["all"] = no restriction; otherwise e.g. ["us-east-1"] */
    allowedRegions: v.array(v.string()),
    /** CIDR-capable IP allowlist. Empty = allow all. */
    allowedIps: v.array(v.string()),
    /** Gateway-enforced requests-per-minute ceiling */
    rateLimitPerMin: v.number(),
    rotatedAt: v.optional(v.number()),
    // Telemetry
    lastUsedAt: v.optional(v.number()),
    lastUsedIp: v.optional(v.string()),
    lastUsedRegion: v.optional(v.string()),
  })
    // HOT PATH: O(1) lookup during gateway verification
    .index("by_keyHash", ["keyHash"])
    // Dashboard list: O(1) by owner
    .index("by_userId", ["userId"])
    // Filtered active keys by owner
    .index("by_userId_status", ["userId", "status"]),

  // ─── Registered Agents (BYOS) ──────────────────────────────────────
  // Money is stored as integer micro-USD (1 = $0.000001), never floats.
  // JSON schemas are stored as strings: Convex field names cannot start with "$" or "_".
  agents: defineTable({
    ownerId: v.string(), // BetterAuth subject ID
    slug: v.string(), // unique, derived from name
    name: v.string(),
    /** Lowercased, whitespace-collapsed name: agent names are unique marketplace-wide. Missing on older rows. */
    nameKey: v.optional(v.string()),
    description: v.string(),
    /** Public R2 URL of the 256x256 logo; the UI falls back to the name's first letter. */
    logoUrl: v.optional(v.string()),
    baseUrl: v.string(), // unique, normalised (no trailing slash)
    version: v.string(),
    manifestAgentId: v.optional(v.string()),
    /** Set for agents built in a low/no-code platform: the marketplace POSTs the webhook directly with X-Marketplace-Key. */
    platform: v.optional(v.literal("n8n")),
    /** True for open-source agents people install and run themselves. Catelog lists them but never hosts or runs them. */
    selfHosted: v.optional(v.boolean()),
    /** Repository and setup details for self-hosted listings. */
    openSource: v.optional(
      v.object({
        repoUrl: v.string(),
        repoFullName: v.string(),
        license: v.optional(v.string()),
        defaultBranch: v.optional(v.string()),
        runtime: v.array(v.string()),
        installCommand: v.optional(v.string()),
        setupGuide: v.optional(v.string()),
        frameworks: v.array(v.string()),
        env: v.array(v.string()),
        screenshots: v.array(v.string()),
        videoUrl: v.optional(v.string()),
      }),
    ),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("suspended"),
      v.literal("archived"),
    ),
    tags: v.array(v.string()), // denormalised for display; filtering uses agent_tags
    /** Short bullet points the creator adds after registering; shown in the agent sheet. */
    keyCapabilities: v.optional(v.array(v.string())),
    /** Models seen during the dry run (auto-filled from telemetry). */
    models: v.array(
      v.object({
        id: v.string(),
        provider: v.optional(v.string()),
      }),
    ),
    capabilities: v.optional(
      v.object({
        streaming: v.optional(v.boolean()),
        delta_stream: v.optional(v.boolean()),
        max_timeout_seconds: v.optional(v.number()),
        execution_modes: v.optional(v.array(v.string())),
        /** SDK `limits.maxConcurrent`: the gateway refuses runs past this many in flight. */
        max_concurrent: v.optional(v.number()),
        /** SDK `limits.rateLimit`, normalised to requests per minute. */
        rate_limit_per_min: v.optional(v.number()),
      }),
    ),
    inputSchemaJson: v.string(),
    outputSchemaJson: v.string(),
    verification: v.object({
      verifiedAt: v.number(),
      latencyMs: v.number(),
    }),
    contractAcceptedAt: v.number(),
    /** Star rating (0 until buyer reviews exist). Missing = 0. Reviews will live in their own table. */
    ratingAvg: v.optional(v.number()),
    ratingCount: v.optional(v.number()),
    /** Consecutive failed /health checks across runs. Reaching the limit pauses the agent. */
    healthFailures: v.optional(v.number()),
    /** Which of the owner's secret keys this agent verifies against, learned from the first run that works. */
    signingKeyId: v.optional(v.id("creator_api_keys")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_slug", ["slug"])
    .index("by_baseUrl", ["baseUrl"])
    .index("by_nameKey", ["nameKey"])
    .index("by_status", ["status", "createdAt"])
    // Daily archive cleanup: archived agents older than the grace period
    .index("by_status_updated", ["status", "updatedAt"]),

  // ─── Skills (SKILL.md packages) ────────────────────────────────────
  // Separate from agents: skills are free listings that Catelog never runs or hosts. A skill goes live the moment
  // it is published and stays "under_review" for 48 hours while Catelog checks it, then becomes "published".
  skills: defineTable({
    ownerId: v.string(),
    slug: v.string(),
    /** `name` from the SKILL.md frontmatter (lowercase-hyphen identifier). */
    name: v.string(),
    description: v.string(),
    /** One of SKILL_CATEGORIES (1 to 3). The first is the primary category. */
    categories: v.array(v.string()),
    license: v.string(),
    version: v.optional(v.string()),
    source: v.union(
      v.object({
        type: v.literal("github"),
        repoUrl: v.string(),
        repoFullName: v.string(),
        branch: v.string(),
        /** Folder that holds SKILL.md ("" = repository root). */
        path: v.string(),
        commitSha: v.optional(v.string()),
      }),
      v.object({
        type: v.literal("zip"),
        fileName: v.string(),
        packageUrl: v.optional(v.string()),
        /** Folder that holds SKILL.md inside the archive. */
        path: v.string(),
      }),
    ),
    /** Lowercase "owner/repo:path" so the same skill can't be listed twice. Empty for ZIP uploads. */
    sourceKey: v.string(),
    /** SKILL.md as submitted (capped). */
    skillMd: v.string(),
    compatibility: v.optional(v.string()),
    allowedTools: v.optional(v.string()),
    fileCount: v.number(),
    sizeBytes: v.number(),
    /** Results of the automatic checks at submit time. */
    checks: v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        level: v.union(v.literal("pass"), v.literal("warn"), v.literal("fail")),
        message: v.string(),
      }),
    ),
    /** Outline colour of the SKILL.md logo (one of SKILL_LOGO_COLORS). */
    logoColor: v.string(),
    status: v.union(v.literal("under_review"), v.literal("published"), v.literal("removed")),
    /** When the 48-hour review window closes. */
    reviewEndsAt: v.number(),
    /** Review average (half stars) and count; kept in step by skillReviews. Missing = no reviews. */
    ratingAvg: v.optional(v.number()),
    ratingCount: v.optional(v.number()),
    legalAcceptedAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId", "createdAt"])
    .index("by_slug", ["slug"])
    .index("by_sourceKey", ["sourceKey"])
    // Hourly job promotes skills whose review window has passed
    .index("by_status_reviewEndsAt", ["status", "reviewEndsAt"]),

  skill_reviews: defineTable({
    skillId: v.id("skills"),
    userId: v.string(),
    userName: v.string(),
    userAvatar: v.optional(v.string()),
    rating: v.number(),
    comment: v.string(),
    likes: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_skill_created", ["skillId", "createdAt"]),

  // Version history: one row per published version (the newest row is the current version).
  // Written by agents.reRegister; older agents get their first row backfilled on their first re-register.
  agent_versions: defineTable({
    agentId: v.id("agents"),
    version: v.string(),
    /** Schema snapshot taken when this version was published. */
    inputSchemaJson: v.string(),
    outputSchemaJson: v.string(),
    capabilities: v.optional(v.any()),
    /** Optional release note. */
    changelog: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_agent_created", ["agentId", "createdAt"])
    .index("by_agent_version", ["agentId", "version"]),

  // Join table so the marketplace can filter by tag (Convex cannot index arrays)
  agent_tags: defineTable({
    agentId: v.id("agents"),
    tagId: v.string(),
  })
    .index("by_tag", ["tagId"])
    .index("by_agent", ["agentId"]),

  // Append-only price history. The newest row is the current price;
  // billing records reference the row a run was charged under.
  agent_pricing: defineTable({
    agentId: v.id("agents"),
    plan: v.union(
      v.object({
        shape: v.literal("per_run"),
        priceMicros: v.number(),
        /** Creator's private floor. NEVER return this from buyer-facing queries. */
        negotiation: v.optional(v.object({ minPriceMicros: v.number() })),
      }),
      v.object({
        shape: v.literal("per_unit"),
        unitLabel: v.string(),
        countKey: v.string(),
        outputKey: v.string(),
        pricePerUnitMicros: v.number(),
        minChargeMicros: v.number(),
        maxUnitsPerRun: v.optional(v.number()),
      }),
      v.object({
        shape: v.literal("tiered"),
        fieldKey: v.string(),
        tiers: v.array(
          v.object({ value: v.string(), priceMicros: v.number() }),
        ),
      }),
    ),
    createdAt: v.number(),
  }).index("by_agent_created", ["agentId", "createdAt"]),

  // Running counters, one row per agent. Kept apart from `agents` so every run's write
  // doesn't re-trigger queries that read the agent. Average latency = totalLatencyMs / totalRuns.
  agent_stats: defineTable({
    agentId: v.id("agents"),
    totalRuns: v.number(),
    successRuns: v.number(),
    failedRuns: v.number(),
    /** Sum of latency over ALL runs (success and failed). */
    totalLatencyMs: v.number(),
    lastRunAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_agent", ["agentId"]),

  // One review per (agent, user). Name and avatar are snapshotted when written.
  agent_reviews: defineTable({
    agentId: v.id("agents"),
    userId: v.string(), // BetterAuth subject ID
    userName: v.string(),
    userAvatar: v.optional(v.string()),
    rating: v.number(), // 1–5
    comment: v.string(),
    /** Like counter only; who liked is not stored. Missing = 0. */
    likes: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_agent_created", ["agentId", "createdAt"])
    .index("by_agent_user", ["agentId", "userId"]),

  // ─── Chef chats ────────────────────────────────────────────────────
  // Read model for the UI. The LangGraph checkpoint in Postgres is the execution truth; these rows are
  // written by a background outbox and never block the chat.
  chats: defineTable({
    chatId: v.string(), // uuid in the URL and the LangGraph thread id (namespaced by user there)
    userId: v.string(),
    title: v.string(),
    createdAt: v.number(),
    lastMessageAt: v.number(),
  })
    .index("by_chatId", ["chatId"])
    .index("by_user_last", ["userId", "lastMessageAt"]),

  chat_messages: defineTable({
    chatId: v.string(),
    userId: v.string(),
    /** Client/service generated uuid: makes a retried write a no-op. */
    messageId: v.string(),
    role: v.union(v.literal("user"), v.literal("assistant")),
    /** proposal = a run-approval card (see chat_runs); run_done = a run started from this chat has finished. */
    kind: v.union(v.literal("text"), v.literal("refusal"), v.literal("proposal"), v.literal("run_done")),
    text: v.string(),
    proposalId: v.optional(v.string()),
    runId: v.optional(v.string()),
    /** How long the chef took to answer, saved with the reply. */
    durationMs: v.optional(v.number()),
    /** User messages: that turn's trace (steps, tool calls with results and timings), JSON, so a reload shows it. */
    meta: v.optional(v.string()),
    createdAt: v.number(),
    /** Position inside one batch, to keep order when createdAt ties. */
    ord: v.number(),
  })
    .index("by_chat_order", ["chatId", "createdAt", "ord"])
    .index("by_chat_message", ["chatId", "messageId"]),

  // A chef run proposal: the human approves or denies it (HITL) before any credits are held.
  // The card and the runs it started are rebuilt from this row after a refresh.
  chat_runs: defineTable({
    chatId: v.string(),
    userId: v.string(),
    proposalId: v.string(),
    agents: v.array(
      v.object({
        agentId: v.id("agents"),
        slug: v.string(),
        name: v.string(),
        logoUrl: v.optional(v.string()),
        /** Most this run can cost: tiered plans hold their highest tier. Per-unit: the minimum the wallet must cover. */
        holdCredits: v.number(),
        tiered: v.boolean(),
        /** Per-unit plans are held after the user enters the count, not on approval. Credits include the fee. */
        perUnit: v.optional(v.object({ label: v.string(), unitCredits: v.number(), maxUnits: v.optional(v.number()) })),
      }),
    ),
    totalCredits: v.number(),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("denied"), v.literal("expired")),
    runIds: v.array(v.id("runs")),
    createdAt: v.number(),
    expiresAt: v.number(),
    decidedAt: v.optional(v.number()),
  }).index("by_proposal", ["proposalId"]),

  // Thumbs up/down on a chef reply, with a snapshot of the exchange, for admin review and (later) evals.
  // One row per user per reply: voting again updates it, un-voting deletes it. Nothing here is read by the agent.
  chef_feedback: defineTable({
    chatId: v.string(),
    userId: v.string(),
    /** The assistant reply that was voted on (chat_messages.messageId). */
    messageId: v.string(),
    vote: v.union(v.literal("up"), v.literal("down")),
    /** Snapshots at vote time, so later edits, rewinds or deletes of the chat don't lose what was judged. */
    replyText: v.string(),
    userMessageId: v.optional(v.string()),
    userText: v.optional(v.string()),
    /** That turn's trace JSON (guard verdict, model, tool calls and timings), as saved on the user message. */
    trace: v.optional(v.string()),
    /** LangSmith thread (the chat id) to open the full trace. */
    langsmithThreadId: v.string(),
    /** Optional reason the user typed (not collected by the UI yet). */
    comment: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user_message", ["userId", "messageId"])
    .index("by_chat", ["chatId"])
    .index("by_vote_time", ["vote", "updatedAt"]),

  // For daily stats store.
  agent_stats_daily: defineTable({
    agentId: v.id("agents"),
    day: v.string(), // "2026-11-02" (UTC)
    totalRuns: v.number(),
    successRuns: v.number(),
    failedRuns: v.number(),
    totalLatencyMs: v.number(),
  }).index("by_agent_day", ["agentId", "day"]),

  // Daily per-caller usage of an agent (creator analytics: who is calling, how often, how well).
  agent_callers_daily: defineTable({
    agentId: v.id("agents"),
    userId: v.string(),
    day: v.string(), // UTC
    userName: v.optional(v.string()),
    userAvatar: v.optional(v.string()),
    lastIp: v.optional(v.string()),
    lastRegion: v.optional(v.string()),
    totalRuns: v.number(),
    successRuns: v.number(),
    failedRuns: v.number(),
    totalLatencyMs: v.number(),
  })
    .index("by_agent_day", ["agentId", "day"])
    .index("by_agent_day_user", ["agentId", "day", "userId"]),

  // ─── Gateway runs ──────────────────────────────────────────────────
  // One row per accepted run. The Temporal workflow (id = "run-<runId>") owns its lifecycle
  // and reports back through /worker/run-status. Never holds the agent's baseUrl.
  runs: defineTable({
    agentId: v.id("agents"),
    userId: v.string(), // caller: BetterAuth subject ID
    source: v.union(v.literal("key"), v.literal("session")),
    keyId: v.optional(v.id("creator_api_keys")),
    status: v.union(
      v.literal("awaiting_input"), // payment held, waiting for the buyer to fill the input form
      v.literal("queued"),
      v.literal("running"),
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    inputJson: v.string(),
    /** Big inputs (uploaded files as base64) live in file storage, not in this row. Deleted when the run ends. */
    inputStorageId: v.optional(v.id("_storage")),
    inputLarge: v.optional(v.boolean()),
    /** Escrow in credits (100 credits = $1). Counts against the buyer's wallet until settled or released. */
    holdCredits: v.optional(v.number()),
    holdStatus: v.optional(v.union(v.literal("held"), v.literal("settled"), v.literal("released"))),
    chargedCredits: v.optional(v.number()),
    workflowId: v.optional(v.string()),
    /** Resolved at admission: agent's max_timeout_seconds, else the gateway default. */
    timeoutSeconds: v.number(),
    error: v.optional(v.object({ code: v.string(), message: v.string() })),
    createdAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    /** Latest `task.progress` percent from the agent (0-100), for live progress bars. */
    progressPct: v.optional(v.number()),
    /** What the agent returned (schema-checked), kept for the Output tab. Clipped, see MAX_OUTPUT_CHARS. */
    // ─── Trace: who called, from where, how long it took ───
    callerName: v.optional(v.string()),
    callerAvatar: v.optional(v.string()),
    clientIp: v.optional(v.string()),
    /** Region/country as far as the edge told us (header or geo header). */
    clientRegion: v.optional(v.string()),
    /** Total wall time from admission to the final status. */
    durationMs: v.optional(v.number()),
    /** Set when the chef started this run: its end is announced in that chat. */
    chatId: v.optional(v.string()),
    /** Set when this run is one step of a pipeline. Such runs are shown in the pipeline's trace, not under Runs. */
    pipelineRunId: v.optional(v.id("pipeline_runs")),
  })
    .index("by_agent_status", ["agentId", "status"])
    .index("by_user_created", ["userId", "createdAt"])
    .index("by_user_hold", ["userId", "holdStatus"])
    .index("by_status_created", ["status", "createdAt"]),

  // ─── MCP run requests (human-in-the-loop) ──────────────────────────
  // An MCP client (Claude, Codex, Hermes...) asks to run an agent. Nothing is held or run until the owner approves
  // in the web app (or the request is under their auto-approve limit). Input is kept so the human can review it.
  mcp_run_requests: defineTable({
    /** SHA-256 of the one-time token in the approval email link. The token itself is never stored. */
    emailTokenHash: v.optional(v.string()),
    userId: v.string(),
    agentId: v.id("agents"),
    slug: v.string(),
    agentName: v.string(),
    inputJson: v.string(),
    /** Most this run can cost (credits). Shown on the approval card. */
    holdCredits: v.number(),
    /** Which MCP client asked (OAuth client id / name), for the approval card. */
    clientName: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("denied"),
      v.literal("expired"),
      v.literal("failed"),
    ),
    runId: v.optional(v.id("runs")),
    reason: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    decidedAt: v.optional(v.number()),
  })
    .index("by_email_token", ["emailTokenHash"])
    .index("by_user_status", ["userId", "status"])
    .index("by_user_created", ["userId", "createdAt"]),

  // Per-user MCP approval policy. No row (or 0) means every MCP run needs a human click.
  mcp_settings: defineTable({
    userId: v.string(),
    /** Runs whose maximum cost is at or under this many credits start without asking. */
    autoApproveCredits: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  // What the agent returned, kept apart from `runs` so lists of runs never load large outputs.
  run_outputs: defineTable({
    runId: v.id("runs"),
    outputJson: v.string(), // clipped, see MAX_OUTPUT_CHARS
  }).index("by_run", ["runId"]),

  // Live feed of what the agent emitted (SSE events) plus gateway notes, so a reload loses nothing.
  run_events: defineTable({
    runId: v.id("runs"),
    seq: v.number(),
    type: v.string(), // "task.progress", "task.delta", "health", "schema.check", ...
    dataJson: v.string(), // clipped, see MAX_EVENT_CHARS
    at: v.number(),
  }).index("by_run_seq", ["runId", "seq"]),

  // ─── Creator analytics ─────────────────────────────────────────────
  // NEVER stores run input or output (buyer data is confidential): only who/where/how long/how much.
  // One immutable row per finished run. Source of truth for run-level tables and for rebuilding the rollups below.
  run_metrics: defineTable({
    runId: v.id("runs"),
    agentId: v.id("agents"),
    /** Agent owner, denormalised so a creator's whole portfolio is one index read. */
    ownerId: v.string(),
    callerId: v.string(),
    callerName: v.optional(v.string()),
    source: v.union(v.literal("key"), v.literal("session")),
    keyId: v.optional(v.id("creator_api_keys")),
    outcome: v.union(v.literal("succeeded"), v.literal("failed"), v.literal("cancelled")),
    /** Gateway error code on failure (e.g. "timeout", "schema_mismatch"); never the message body. */
    errorCode: v.optional(v.string()),
    /** Region/country as reported by the edge, and the raw caller IP for abuse review. */
    region: v.optional(v.string()),
    country: v.optional(v.string()),
    clientIp: v.optional(v.string()),
    /** Time spent waiting before the agent started, and the agent's own execution time. */
    queueMs: v.optional(v.number()),
    durationMs: v.number(),
    /** Charged to the buyer, in credits (100 = $1) and integer micro-USD. 0 for failed or cancelled runs. */
    costCredits: v.number(),
    costMicros: v.number(),
    pricingId: v.optional(v.id("agent_pricing")),
    agentVersion: v.optional(v.string()),
    day: v.string(), // UTC "2026-11-09"
    createdAt: v.number(),
    finishedAt: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_agent_finished", ["agentId", "finishedAt"])
    .index("by_owner_finished", ["ownerId", "finishedAt"])
    .index("by_agent_caller", ["agentId", "callerId", "finishedAt"])
    .index("by_agent_outcome", ["agentId", "outcome", "finishedAt"]),

  // Rollup: runs per agent, per day, per region. Feeds the "where are calls coming from" map.
  agent_regions_daily: defineTable({
    agentId: v.id("agents"),
    ownerId: v.string(),
    day: v.string(),
    region: v.string(), // "unknown" when the edge sent nothing
    totalRuns: v.number(),
    successRuns: v.number(),
    failedRuns: v.number(),
    totalLatencyMs: v.number(),
  })
    .index("by_agent_day_region", ["agentId", "day", "region"])
    .index("by_owner_day", ["ownerId", "day"]),

  // Rollup: latency distribution per agent per day, for p50/p95/p99 without scanning run_metrics.
  // Fixed bucket upper bounds (ms): 250, 500, 1000, 2000, 5000, 10000, 30000, 60000, 120000, +inf.
  agent_latency_daily: defineTable({
    agentId: v.id("agents"),
    day: v.string(),
    buckets: v.array(v.number()), // counts, same order as the bounds above
    maxLatencyMs: v.number(),
    totalQueueMs: v.number(),
    queuedRuns: v.number(),
  }).index("by_agent_day", ["agentId", "day"]),

  // Rollup: error codes per agent per day, so failures can be explained, not only counted.
  agent_errors_daily: defineTable({
    agentId: v.id("agents"),
    day: v.string(),
    errorCode: v.string(),
    count: v.number(),
  }).index("by_agent_day_code", ["agentId", "day", "errorCode"]),

  // ─── Creator revenue ───────────────────────────────────────────────
  // Append-only ledger: one row per settled run. Fee rates are SNAPSHOTTED on the row (basis points,
  // 100 bps = 1%) so a later rate change never rewrites history. All money is integer micro-USD.
  //   grossMicros      what the buyer was charged for the run
  //   commissionMicros marketplace commission (12% = 1200 bps) taken from gross
  //   platformFeeMicros extra 1% (100 bps) marketplace platform fee taken from gross
  //   creatorNetMicros grossMicros - commissionMicros - platformFeeMicros
  revenue_ledger: defineTable({
    runId: v.id("runs"),
    agentId: v.id("agents"),
    creatorId: v.string(),
    buyerId: v.string(),
    pricingId: v.optional(v.id("agent_pricing")),
    grossMicros: v.number(),
    commissionBps: v.number(),
    commissionMicros: v.number(),
    platformFeeBps: v.number(),
    platformFeeMicros: v.number(),
    creatorNetMicros: v.number(),
    /** pending: inside the dispute/clearing window. available: payable. paid: included in a payout. reversed: refunded. */
    status: v.union(
      v.literal("pending"),
      v.literal("available"),
      v.literal("paid"),
      v.literal("reversed"),
    ),
    /** When a pending row becomes available. */
    availableAt: v.number(),
    payoutId: v.optional(v.id("creator_payouts")),
    /** Set when status = reversed (refund or chargeback). */
    reversedAt: v.optional(v.number()),
    reversalReason: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_creator_created", ["creatorId", "createdAt"])
    .index("by_agent_created", ["agentId", "createdAt"])
    .index("by_creator_status", ["creatorId", "status", "createdAt"])
    .index("by_status_available", ["status", "availableAt"])
    .index("by_payout", ["payoutId"]),

  // Rollup: a creator's earnings per agent per day, so the Revenue page never scans the ledger.
  creator_revenue_daily: defineTable({
    creatorId: v.string(),
    agentId: v.id("agents"),
    day: v.string(),
    settledRuns: v.number(),
    grossMicros: v.number(),
    commissionMicros: v.number(),
    platformFeeMicros: v.number(),
    creatorNetMicros: v.number(),
    reversedMicros: v.number(),
  })
    .index("by_creator_day", ["creatorId", "day"])
    .index("by_agent_day", ["agentId", "day"]),

  // Money paid out to the creator. A payout groups ledger rows (revenue_ledger.payoutId).
  creator_payouts: defineTable({
    creatorId: v.string(),
    amountMicros: v.number(),
    currency: v.literal("USD"),
    status: v.union(
      v.literal("requested"),
      v.literal("processing"),
      v.literal("paid"),
      v.literal("failed"),
    ),
    /** Payment provider's reference (transfer id); no bank details are stored here. */
    providerRef: v.optional(v.string()),
    failureReason: v.optional(v.string()),
    periodStart: v.number(),
    periodEnd: v.number(),
    requestedAt: v.number(),
    paidAt: v.optional(v.number()),
  })
    .index("by_creator_requested", ["creatorId", "requestedAt"])
    .index("by_status", ["status", "requestedAt"]),

  // ─── Razorpay top-up orders ─────────────────────────────────────────
  // One row per Razorpay order. Credits are priced here at order time (src/lib/topup-pricing.ts)
  // and granted from this row once the payment signature (or webhook) is verified, never from client input.
  payment_orders: defineTable({
    orderId: v.string(),
    userId: v.string(),
    amountUsd: v.number(),
    amountPaise: v.number(),
    currency: v.string(),
    baseCredits: v.number(),
    bonusPct: v.number(),
    bonusCredits: v.number(),
    totalCredits: v.number(),
    status: v.union(v.literal("created"), v.literal("paid"), v.literal("failed")),
    paymentId: v.optional(v.string()),
    createdAt: v.number(),
    paidAt: v.optional(v.number()),
  })
    .index("by_order", ["orderId"])
    .index("by_user_created", ["userId", "createdAt"]),

  // ─── Wallet transactions ───────────────────────────────────────────
  // Append-only statement of every change to a user's credit balance (100 credits = $1).
  // Written in the same transaction that moves the balance. Agent name/logo are snapshotted so the
  // history never changes when an agent is renamed. Escrow holds are not rows: only the final charge is.
  wallet_transactions: defineTable({
    userId: v.string(),
    type: v.union(
      v.literal("topup"), // Razorpay deposit, credit
      v.literal("withdrawal"), // payout, debit
      v.literal("run_charge"), // buyer charged for a run, debit
      v.literal("run_earning"), // creator's share of a run once the 48h hold clears, credit
      v.literal("earning_reversal"), // earning taken back after a refund/dispute, debit
    ),
    direction: v.union(v.literal("credit"), v.literal("debit")),
    /** Always positive; `direction` gives the sign. */
    credits: v.number(),
    /** Wallet balance right after this row. Missing while an earning is still pending. */
    balanceAfter: v.optional(v.number()),
    status: v.union(v.literal("success"), v.literal("pending"), v.literal("failed")),
    runId: v.optional(v.id("runs")),
    agentId: v.optional(v.id("agents")),
    agentName: v.optional(v.string()),
    agentLogoUrl: v.optional(v.string()),
    /** Set when an MCP client (Claude Code, Codex, Hermes...) ran the agent on the user's behalf, e.g. "Claude Code". */
    via: v.optional(v.string()),
    /** Payment order id (topup) or payout id (withdrawal). */
    ref: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user_created", ["userId", "createdAt"])
    .index("by_run", ["runId"])
    .index("by_ref", ["ref"]),

  // ─── Pipeline index ─────────────────────────────────────────────────
  // Lets the pipeline builder find next-step agents without scanning the catalog. One row per runnable (hosted)
  // agent: self-hosted listings are never indexed. `agent_accepts` is an inverted index: one row per required-input
  // meaning, so "which agents can take a URL / markdown / company name" is a bounded index read at any catalog size.
  agent_io: defineTable({
    agentId: v.id("agents"),
    /** Lowercased name + tags + description, for the search bar. */
    searchText: v.string(),
    /** Semantic types of required inputs without a default. */
    accepts: v.array(v.string()),
    /** Semantic types this agent's outputs can provide. */
    provides: v.array(v.string()),
    /** Static quality score used to order a bucket (rating and volume). */
    rank: v.number(),
    schemaVersion: v.string(),
  })
    .index("by_agent", ["agentId"])
    .searchIndex("search_text", { searchField: "searchText" }),

  agent_accepts: defineTable({
    semType: v.string(),
    rank: v.number(),
    agentId: v.id("agents"),
  })
    .index("by_type_rank", ["semType", "rank"])
    .index("by_agent", ["agentId"]),

  // ─── Pipeline runs ──────────────────────────────────────────────────
  // One row per pipeline execution. Each step is a normal row in `runs` (billed, traced, listed under Runs); this
  // only keeps the order and the link, so charges, durations, events and outputs are always read live from `runs`.
  pipeline_runs: defineTable({
    userId: v.string(),
    name: v.string(),
    /** The saved pipeline this run came from, if it was saved. */
    pipelineId: v.optional(v.id("pipelines")),
    /** The chat that started it: the chef posts a note there when the pipeline ends. */
    chatId: v.optional(v.string()),
    status: v.union(v.literal("queued"), v.literal("running"), v.literal("succeeded"), v.literal("failed"), v.literal("cancelled")),
    /** Frozen at admission: editing the pipeline later never changes a run. */
    steps: v.array(
      v.object({
        stepId: v.string(),
        agentSlug: v.string(),
        agentName: v.string(),
        logoUrl: v.optional(v.string()),
        runId: v.optional(v.id("runs")),
        status: v.string(), // pending | running | succeeded | failed | skipped
        error: v.optional(v.string()),
        /** Mapping[] and typed manual values, as JSON. */
        mappingsJson: v.optional(v.string()),
        manualJson: v.optional(v.string()),
        /** This step's share of the chain hold, moved onto its run when the step starts. */
        holdCredits: v.optional(v.number()),
        timeoutSeconds: v.optional(v.number()),
      }),
    ),
    /** Escrow still held for steps that have not started. Counts against the wallet while holdStatus is "held". */
    holdCredits: v.optional(v.number()),
    holdStatus: v.optional(v.union(v.literal("held"), v.literal("released"))),
    workflowId: v.optional(v.string()),
    idempotencyKey: v.optional(v.string()),
    /** Past this the reaper closes the run and releases the hold (the workflow normally finishes long before). */
    deadlineAt: v.optional(v.number()),
    error: v.optional(v.object({ code: v.string(), message: v.string() })),
    createdAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
  })
    .index("by_user_created", ["userId", "createdAt"])
    .index("by_user_hold", ["userId", "holdStatus"])
    .index("by_user_idem", ["userId", "idempotencyKey"])
    .index("by_pipeline_created", ["pipelineId", "createdAt"])
    .index("by_status_deadline", ["status", "deadlineAt"]),

  // ─── Saved pipelines ────────────────────────────────────────────────
  // The definition the builder edits. Runs copy it into pipeline_runs.steps, so a run never changes under an edit.
  pipelines: defineTable({
    userId: v.string(),
    name: v.string(),
    steps: v.array(
      v.object({
        stepId: v.string(),
        agentId: v.id("agents"),
        agentSlug: v.string(),
        /** Mapping[] as JSON. */
        mappingsJson: v.string(),
        /** What the user typed, by input path (form strings), as JSON. */
        manualJson: v.string(),
      }),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user_updated", ["userId", "updatedAt"]),

  // ─── Rate Limit Sliding Window ──────────────────────────────────────
  // One document per (keyId, windowMinute). TTL-cleaned by a scheduled job.
  api_key_rate_windows: defineTable({
    keyId: v.string(), // creator_api_keys._id as string
    /** Unix minute bucket: Math.floor(Date.now() / 60_000) */
    windowMinute: v.number(),
    /** Number of requests in this 1-minute window */
    count: v.number(),
    /** Absolute ms timestamp — lets a scheduled job purge old rows */
    expiresAt: v.number(),
  })
    .index("by_keyId_window", ["keyId", "windowMinute"])
    .index("by_expiresAt", ["expiresAt"]),

  /** The public contact page's messages (see contact.ts). */
  contact_messages: defineTable({
    email: v.string(),
    message: v.string(),
    createdAt: v.number(),
  }).index("by_created", ["createdAt"]),
});
