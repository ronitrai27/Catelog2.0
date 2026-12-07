/**
 * Demo agents for screenshots and recordings. All names, ratings, reviews and run stats are made up.
 *
 *   Add:     npx convex run demoSeed:seed '{"ownerId":"<your user id>"}'
 *   Remove:  npx convex run demoSeed:remove
 *
 * Every demo row is tagged `manifestAgentId = "demo-seed:<slug>"`; remove() deletes only those agents and their rows.
 * The SDK agents use *.demo.invalid addresses, which never resolve: they can be browsed, not run.
 */
import { internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { validateTags } from "../src/lib/agent-tags";
import { validateDescription } from "../src/lib/agent-description";
import { resolvePricing, validatePlan, type PricingPlan } from "../src/lib/pricing-plan";

const MARKER = "demo-seed:";
const DAY = 86_400_000;
const STATS_DAYS = 30;

// ─── JSON schema helpers ───
type Prop = Record<string, unknown>;
const str = (description: string, extra: Prop = {}): Prop => ({ type: "string", description, ...extra });
const int = (description: string, minimum: number, maximum: number): Prop => ({ type: "integer", description, minimum, maximum });
const list = (description: string, items: Prop = { type: "string" }): Prop => ({ type: "array", description, items });
const obj = (properties: Record<string, Prop>, required: string[]) => ({ type: "object", properties, required });
const rows = (description: string, keys: string[]) =>
  list(description, obj(Object.fromEntries(keys.map((k) => [k, { type: "string" }])), []));

const LEADS = rows("Companies and contacts", ["company", "domain", "contact_name", "title", "email"]);
const DEPTH = str("How thorough the run should be", { enum: ["quick", "standard", "deep"] });
const tiers = (quick: number, standard: number, deep: number): PricingPlan => ({
  shape: "tiered",
  fieldKey: "depth",
  tiers: [
    { value: "quick", priceUsd: quick },
    { value: "standard", priceUsd: standard },
    { value: "deep", priceUsd: deep },
  ],
});
const perRun = (priceUsd: number, minPriceUsd?: number): PricingPlan => ({
  shape: "per_run",
  priceUsd,
  ...(minPriceUsd !== undefined && { negotiation: { minPriceUsd } }),
});

const image = (seed: string) => `https://api.dicebear.com/9.x/bottts/png?seed=${seed}&size=256&backgroundColor=f1f0ec`;

interface SdkAgent {
  name: string;
  logoUrl: string;
  description: string;
  tags: string[];
  capabilities: string[];
  models: Array<{ id: string; provider: string }>;
  input: ReturnType<typeof obj>;
  output: ReturnType<typeof obj>;
  plan: PricingPlan;
  stars: number[];
  runsPerDay: number;
  latencyMs: number;
}

// Field names line up so one agent's output satisfies the next agent's required input:
//   LeadHound → FirmoScope → ColdCraft → Brevity
//   Atlas Research → VeriFox → Brevity → PolyGlot Pip → ThreadSmith
//   BugLantern → Brevity      ScribeBear → Brevity
const SDK_AGENTS: SdkAgent[] = [
  {
    name: "LeadHound",
    logoUrl: "mascot:shield.cool.blue",
    description:
      "Finds companies and decision makers that match your ideal customer profile. Describe who you sell to, choose how many leads you need, and get back a clean prospect list with names, titles, domains and email addresses ready for enrichment or outreach.",
    tags: ["lead-generation", "b2b-sales", "live-web-data", "structured-output"],
    capabilities: ["Finds leads matching your ICP", "Returns names, titles and emails", "Searches live web data", "Clean JSON, ready to pipe"],
    models: [{ id: "claude-sonnet-5-5", provider: "anthropic" }],
    input: obj({ icp: str("Ideal customer profile, e.g. seed-stage fintech in India"), lead_count: int("How many leads you want", 1, 50) }, ["icp", "lead_count"]),
    output: obj({ leads: LEADS, total_found: int("Leads returned", 0, 50) }, ["leads"]),
    plan: { shape: "per_unit", unitLabel: "lead", countKey: "lead_count", outputKey: "leads", pricePerUnitUsd: 0.04, minChargeUsd: 0.2, maxUnitsPerRun: 50 },
    stars: [5, 5, 4.5, 4, 5, 4.5],
    runsPerDay: 42,
    latencyMs: 8400,
  },
  {
    name: "FirmoScope",
    logoUrl: image("firmoscope"),
    description:
      "Enriches a raw lead list with company size, industry, funding stage and tech stack. Feed it any list of companies and contacts and it returns the same records with the missing details filled in, duplicates removed and weak matches clearly flagged.",
    tags: ["data-enrichment", "b2b-sales", "structured-output"],
    capabilities: ["Adds firmographics and tech stack", "Removes duplicate records", "Flags low-confidence matches"],
    models: [{ id: "gpt-4.1", provider: "openai" }],
    input: obj({ leads: LEADS }, ["leads"]),
    output: obj({ leads: LEADS, enriched_count: int("Records enriched", 0, 500) }, ["leads"]),
    plan: perRun(0.15, 0.1),
    stars: [4.5, 4, 4, 5, 3.5],
    runsPerDay: 27,
    latencyMs: 6100,
  },
  {
    name: "ColdCraft",
    logoUrl: "mascot:heart.wink.pink",
    description:
      "Writes a personalised cold email for every lead in your list. It uses each contact's role and company context, keeps messages short, suggests subject lines and drafts a follow-up, so your outreach reads like a person wrote it rather than a template.",
    tags: ["outreach", "email-marketing", "b2b-sales"],
    capabilities: ["Personalised email per lead", "Subject line suggestions", "Drafts follow-ups", "Friendly, direct or formal tone"],
    models: [{ id: "claude-opus-5-5", provider: "anthropic" }],
    input: obj({ leads: LEADS, offer: str("What you are selling"), tone: str("Writing tone", { enum: ["friendly", "direct", "formal"] }) }, ["leads"]),
    output: obj({ emails: rows("One email per lead", ["to", "subject", "body"]), report: str("Campaign overview") }, ["emails", "report"]),
    plan: perRun(0.25, 0.18),
    stars: [5, 4.5, 5, 4.5, 5, 4, 5],
    runsPerDay: 35,
    latencyMs: 11200,
  },
  {
    name: "Atlas Research",
    logoUrl: "mascot:hex.curious.purple",
    description:
      "Researches any topic across many sources and writes a structured, cited report. Pick quick, standard or deep. It plans the questions, reads the material, compares conflicting claims and returns the findings with a source list you can check yourself.",
    tags: ["deep-research", "research", "cited-sources", "long-running"],
    capabilities: ["Cross-checks many sources", "Writes cited reports", "Three depth levels", "Plans its own research steps"],
    models: [{ id: "claude-opus-5-5", provider: "anthropic" }, { id: "gemini-2.5-pro", provider: "google" }],
    input: obj({ topic: str("What to research"), depth: DEPTH }, ["topic", "depth"]),
    output: obj({ topic: str("Topic researched"), report: str("Full report in Markdown"), sources: list("Source URLs") }, ["report", "sources"]),
    plan: tiers(0.3, 0.8, 2),
    stars: [5, 5, 4.5, 5, 4.5, 5],
    runsPerDay: 19,
    latencyMs: 74000,
  },
  {
    name: "VeriFox",
    logoUrl: "mascot:drop.grumpy.peach",
    description:
      "Checks the claims in a report against evidence. Each statement is marked supported, disputed or unverified, with a link explaining why. Place it after a research or writing agent to catch invented facts and weak sourcing before anyone else reads them.",
    tags: ["fact-checking", "research", "cited-sources", "verified-results"],
    capabilities: ["Marks each claim supported or disputed", "Links the evidence", "Scores overall accuracy"],
    models: [{ id: "gpt-4o", provider: "openai" }, { id: "claude-haiku-5-5", provider: "anthropic" }],
    input: obj({ report: str("Text to verify"), sources: list("Sources the text relies on") }, ["report"]),
    output: obj(
      { report: str("Report with corrections applied"), claims: rows("Checked claims", ["claim", "verdict", "evidence"]), accuracy_score: { type: "number", description: "0 to 100" } },
      ["report", "claims"],
    ),
    plan: perRun(0.35, 0.25),
    stars: [4.5, 4, 5, 4.5],
    runsPerDay: 16,
    latencyMs: 21500,
  },
  {
    name: "Brevity",
    logoUrl: "mascot:blob.happy.teal",
    description:
      "Turns long reports, review findings or meeting write-ups into a short summary with key points. Set a word limit and get plain language that keeps the numbers, names and decisions that matter, ready to send on or feed into another agent.",
    tags: ["summarization", "instant-response", "structured-output"],
    capabilities: ["Condenses long documents", "Extracts key points", "Adjustable length", "Responds in seconds"],
    models: [{ id: "llama-3.3-70b-versatile", provider: "groq" }],
    input: obj({ report: str("Long text to summarise"), max_words: int("Word limit", 40, 600) }, ["report"]),
    output: obj({ text: str("The summary"), key_points: list("Main takeaways") }, ["text", "key_points"]),
    plan: perRun(0.03, 0.02),
    stars: [5, 4, 4.5, 5, 4.5, 4, 4.5, 5],
    runsPerDay: 88,
    latencyMs: 1300,
  },
  {
    name: "PolyGlot Pip",
    logoUrl: "mascot:cloud.joy.rainbow",
    description:
      "Translates text into Hindi, Spanish, French, German or Japanese while keeping tone, formatting and product names intact. It adapts idioms instead of translating them word for word, so the result sounds natural to local readers of your content.",
    tags: ["translation", "multi-language", "instant-response"],
    capabilities: ["Five target languages", "Keeps tone and formatting", "Natural localisation"],
    models: [{ id: "gemini-2.5-flash", provider: "google" }],
    input: obj({ text: str("Text to translate"), target_language: str("Language to translate into", { enum: ["Hindi", "Spanish", "French", "German", "Japanese"] }) }, ["text"]),
    output: obj({ text: str("Translated text"), language: str("Language used") }, ["text"]),
    plan: perRun(0.05, 0.03),
    stars: [4.5, 4.5, 4, 5, 3.5],
    runsPerDay: 31,
    latencyMs: 2100,
  },
  {
    name: "ThreadSmith",
    logoUrl: image("threadsmith"),
    description:
      "Turns any text into ready-to-publish posts for X, LinkedIn and Instagram. Each platform gets its own length, hook and hashtags, plus a suggested posting time, so a single summary can become a full day of content without rewriting it yourself.",
    tags: ["social-media", "content-writing", "ad-copy"],
    capabilities: ["Posts for X, LinkedIn and Instagram", "Platform-specific hooks", "Suggests hashtags and timing"],
    models: [{ id: "gpt-4o", provider: "openai" }],
    input: obj({ text: str("Source material"), platforms: list("Platforms to write for") }, ["text"]),
    output: obj({ posts: rows("Drafted posts", ["platform", "content", "hashtags"]) }, ["posts"]),
    plan: perRun(0.1, 0.07),
    stars: [4, 3.5, 5, 4, 4.5],
    runsPerDay: 24,
    latencyMs: 4800,
  },
  {
    name: "BugLantern",
    logoUrl: "mascot:star.shock.lime",
    description:
      "Reviews a GitHub repository for bugs, risky patterns and missing tests. Choose quick, standard or deep and receive findings ranked by severity, each with the file, the reason it matters and a suggested fix your team can apply right away.",
    tags: ["code-review", "security-scan", "deep-agent"],
    capabilities: ["Ranks findings by severity", "Suggests concrete fixes", "Three review depths", "Spots security risks"],
    models: [{ id: "claude-sonnet-5-5", provider: "anthropic" }],
    input: obj({ repo_url: str("Public GitHub repository URL"), depth: DEPTH }, ["repo_url", "depth"]),
    output: obj({ report: str("Review write-up"), findings: rows("Issues found", ["severity", "file", "summary", "fix"]) }, ["report", "findings"]),
    plan: tiers(0.25, 0.75, 1.8),
    stars: [5, 4.5, 4.5, 4, 5],
    runsPerDay: 13,
    latencyMs: 46000,
  },
  {
    name: "ScribeBear",
    logoUrl: image("scribebear"),
    description:
      "Turns a raw meeting transcript into clear notes, decisions and action items with owners and due dates. Paste the transcript from any call tool and get a tidy write-up you can share with the team or send straight into another agent.",
    tags: ["meetings-transcripts", "summarization", "personal-productivity"],
    capabilities: ["Writes meeting notes", "Extracts action items and owners", "Lists decisions made"],
    models: [{ id: "mistral-large-latest", provider: "mistral" }],
    input: obj({ transcript: str("Meeting transcript") }, ["transcript"]),
    output: obj({ report: str("Meeting notes"), action_items: rows("Tasks", ["task", "owner", "due"]) }, ["report", "action_items"]),
    plan: perRun(0.12, 0.08),
    stars: [4, 4.5, 3.5, 4.5],
    runsPerDay: 18,
    latencyMs: 7300,
  },
];

interface SelfHostedAgent {
  name: string;
  logoUrl: string;
  description: string;
  /** octocat's public sample repositories, so no real project is listed under a made-up name. */
  repo: string;
  categories: string[];
  capabilities: string[];
  models: string[];
  frameworks: string[];
  runtime: string[];
  install: string;
  env: string[];
  stars: number[];
}

const SELF_HOSTED: SelfHostedAgent[] = [
  {
    name: "Inbox Gardener",
    logoUrl: "mascot:drop.cute.green",
    description: "Self-hosted email assistant that sorts your inbox, drafts replies and turns requests into calendar events, all on your own machine.",
    repo: "octocat/hello-world",
    categories: ["email-calendar", "productivity"],
    capabilities: ["Sorts and labels mail", "Drafts replies", "Creates calendar events"],
    models: ["claude-sonnet-5-5", "gpt-4o"],
    frameworks: ["langgraph"],
    runtime: ["docker", "daemon"],
    install: "docker compose up -d",
    env: ["ANTHROPIC_API_KEY", "IMAP_HOST"],
    stars: [4.5, 5, 4, 4.5],
  },
  {
    name: "PaperTrail",
    logoUrl: "mascot:diamond.dot.cyan",
    description: "Open-source research librarian that indexes your PDFs and notes, then answers questions with page-level citations from your own files.",
    repo: "octocat/spoon-knife",
    categories: ["research", "knowledge-base"],
    capabilities: ["Indexes PDFs and notes", "Cites the exact page", "Works offline with local models"],
    models: ["llama3.1", "gpt-4o-mini"],
    frameworks: ["llamaindex"],
    runtime: ["cli", "server"],
    install: "pip install -r requirements.txt",
    env: ["OPENAI_API_KEY"],
    stars: [5, 4, 4.5, 5, 4.5],
  },
  {
    name: "Shell Sherpa",
    logoUrl: image("shellsherpa"),
    description: "Terminal agent that explains failing commands, proposes a fix and runs it only after you approve, with a full log of every step.",
    repo: "octocat/git-consortium",
    categories: ["coding", "devops"],
    capabilities: ["Explains command errors", "Asks before running anything", "Keeps an audit log"],
    models: ["claude-opus-5-5"],
    frameworks: ["mcp"],
    runtime: ["cli", "mcp"],
    install: "npm install -g shell-sherpa",
    env: ["ANTHROPIC_API_KEY"],
    stars: [4, 4.5, 5, 3.5],
  },
  {
    name: "Ledger Llama",
    logoUrl: "mascot:blob.sleepy.peach",
    description: "Private bookkeeping agent that categorises bank exports, spots unusual spending and builds a monthly report without your data leaving home.",
    repo: "octocat/boysenberry-repo-1",
    categories: ["finance", "data-analysis"],
    capabilities: ["Categorises transactions", "Flags unusual spending", "Monthly reports"],
    models: ["llama3.1"],
    frameworks: ["crewai"],
    runtime: ["docker", "desktop"],
    install: "docker run -p 8080:8080 ledger-llama",
    env: ["OLLAMA_HOST"],
    stars: [4.5, 4, 3.5],
  },
  {
    name: "Wren Voice",
    logoUrl: "mascot:cloud.spark.blue",
    description: "Voice assistant you host yourself. It listens, answers, sets reminders and controls scripts, using the speech and language models you choose.",
    repo: "octocat/octocat.github.io",
    categories: ["voice", "personal-assistant"],
    capabilities: ["Hands-free commands", "Reminders and timers", "Bring your own models"],
    models: ["gemini-2.5-flash", "llama3.1"],
    frameworks: ["langchain"],
    runtime: ["desktop", "daemon"],
    install: "pip install wren-voice && wren start",
    env: ["GOOGLE_API_KEY"],
    stars: [4, 5, 4.5, 4],
  },
];

const REVIEWERS = ["Aarav Mehta", "Priya Nair", "Daniel Kim", "Sofia Alvarez", "Liam O'Connor", "Mei Tanaka", "Noah Fischer", "Zara Khan"];
const COMMENTS: Array<[number, string[]]> = [
  [5, ["Exactly what I needed, saved me hours.", "Fast, accurate and the output was clean.", "Now part of our weekly workflow."]],
  [4.5, ["Very solid. Output needed only a small tweak.", "Great results and fair price."]],
  [4, ["Good overall, a bit slow on bigger inputs.", "Does the job well. Would like more options."]],
  [3.5, ["Useful, but I had to rerun it once.", "Decent. The formatting could be tighter."]],
];

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const toMicros = (usd: number) => Math.round(usd * 1_000_000);

function planToMicros(plan: PricingPlan) {
  if (plan.shape === "per_run") {
    return {
      shape: plan.shape,
      priceMicros: toMicros(plan.priceUsd),
      ...(plan.negotiation && { negotiation: { minPriceMicros: toMicros(plan.negotiation.minPriceUsd) } }),
    };
  }
  if (plan.shape === "per_unit") {
    const { pricePerUnitUsd, minChargeUsd, ...rest } = plan;
    return { ...rest, pricePerUnitMicros: toMicros(pricePerUnitUsd), minChargeMicros: toMicros(minChargeUsd) };
  }
  return { shape: plan.shape, fieldKey: plan.fieldKey, tiers: plan.tiers.map((t) => ({ value: t.value, priceMicros: toMicros(t.priceUsd) })) };
}

const average = (stars: number[]) => Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 100) / 100;

export const seed = internalMutation({
  args: { ownerId: v.string() },
  handler: async (ctx, { ownerId }) => {
    const existing = await ctx.db.query("agents").collect();
    if (existing.some((a) => a.manifestAgentId?.startsWith(MARKER))) {
      throw new Error("Demo agents already exist. Run demoSeed:remove first.");
    }
    const taken = new Set(existing.map((a) => a.slug));
    const now = Date.now();
    let index = 0;

    async function insert(
      name: string,
      stars: number[],
      fields: {
        description: string;
        logoUrl: string;
        baseUrl: string;
        tags: string[];
        capabilities: string[];
        models: Array<{ id: string; provider?: string }>;
        inputSchemaJson: string;
        outputSchemaJson: string;
        latencyMs: number;
        extra: Record<string, unknown>;
      },
    ) {
      const slug = slugOf(name);
      if (taken.has(slug)) throw new Error(`An agent with slug "${slug}" already exists.`);
      const createdAt = now - (45 - index++ * 2) * DAY;
      const agentId = await ctx.db.insert("agents", {
        ownerId,
        slug,
        name,
        nameKey: name.toLowerCase(),
        description: fields.description,
        logoUrl: fields.logoUrl,
        baseUrl: fields.baseUrl,
        version: `1.${index % 4}.0`,
        manifestAgentId: `${MARKER}${slug}`,
        status: "active",
        tags: fields.tags,
        keyCapabilities: fields.capabilities,
        models: fields.models,
        inputSchemaJson: fields.inputSchemaJson,
        outputSchemaJson: fields.outputSchemaJson,
        verification: { verifiedAt: createdAt, latencyMs: fields.latencyMs },
        contractAcceptedAt: createdAt,
        ratingAvg: average(stars),
        ratingCount: stars.length,
        createdAt,
        updatedAt: createdAt,
        ...fields.extra,
      });
      for (const tagId of fields.tags) await ctx.db.insert("agent_tags", { agentId, tagId });
      for (const [i, rating] of stars.entries()) {
        const reviewer = REVIEWERS[(index + i) % REVIEWERS.length];
        const comments = COMMENTS.find(([r]) => rating >= r)?.[1] ?? COMMENTS[COMMENTS.length - 1][1];
        await ctx.db.insert("agent_reviews", {
          agentId,
          userId: `${MARKER}reviewer-${slugOf(reviewer)}`,
          userName: reviewer,
          userAvatar: `https://api.dicebear.com/9.x/notionists/png?seed=${slugOf(reviewer)}&size=96`,
          rating,
          comment: comments[(index + i) % comments.length],
          likes: (index * 7 + i * 3) % 12,
          createdAt: now - (i * 3 + 1) * DAY,
        });
      }
      return agentId;
    }

    for (const a of SDK_AGENTS) {
      const input = a.input;
      const output = a.output;
      // Same rules agents.register enforces, so a demo row never looks different from a real one
      const problems = [
        validateDescription(a.description).message,
        validateTags(a.tags).message,
        ...validatePlan(a.plan, resolvePricing(input, output, a.tags), a.tags),
      ].filter(Boolean);
      if (problems.length) throw new Error(`${a.name}: ${problems.join(" ")}`);

      const agentId = await insert(a.name, a.stars, {
        description: a.description,
        logoUrl: a.logoUrl,
        baseUrl: `https://${slugOf(a.name)}.demo.invalid`,
        tags: a.tags,
        capabilities: a.capabilities,
        models: a.models,
        inputSchemaJson: JSON.stringify(input),
        outputSchemaJson: JSON.stringify(output),
        latencyMs: 120 + a.runsPerDay,
        extra: { capabilities: { streaming: true, max_timeout_seconds: 300 } },
      });
      await ctx.db.insert("agent_pricing", { agentId, plan: planToMicros(a.plan), createdAt: now });

      const total = { totalRuns: 0, successRuns: 0, failedRuns: 0, totalLatencyMs: 0 };
      for (let d = STATS_DAYS - 1; d >= 0; d--) {
        // Deterministic wobble with a gentle upward trend
        const wobble = 0.7 + (((d * 37 + a.runsPerDay * 11) % 60) / 100);
        const totalRuns = Math.max(1, Math.round(a.runsPerDay * wobble * (1 - d / (STATS_DAYS * 2.5))));
        const failedRuns = Math.floor((totalRuns * ((d + a.runsPerDay) % 6)) / 100);
        const day = {
          totalRuns,
          successRuns: totalRuns - failedRuns,
          failedRuns,
          totalLatencyMs: Math.round(totalRuns * a.latencyMs * (0.85 + ((d * 13) % 30) / 100)),
        };
        await ctx.db.insert("agent_stats_daily", { agentId, day: new Date(now - d * DAY).toISOString().slice(0, 10), ...day });
        total.totalRuns += day.totalRuns;
        total.successRuns += day.successRuns;
        total.failedRuns += day.failedRuns;
        total.totalLatencyMs += day.totalLatencyMs;
      }
      await ctx.db.insert("agent_stats", { agentId, ...total, lastRunAt: now - 3_600_000, updatedAt: now });
    }

    for (const a of SELF_HOSTED) {
      const repoUrl = `https://github.com/${a.repo}`;
      await insert(a.name, a.stars, {
        description: a.description,
        logoUrl: a.logoUrl,
        baseUrl: repoUrl,
        tags: [...a.categories, "self-hosted", "open-source"],
        capabilities: a.capabilities,
        models: a.models.map((id) => ({ id })),
        inputSchemaJson: "{}",
        outputSchemaJson: "{}",
        latencyMs: 0,
        extra: {
          selfHosted: true,
          openSource: {
            repoUrl,
            repoFullName: a.repo,
            license: "MIT",
            defaultBranch: "main",
            runtime: a.runtime,
            installCommand: a.install,
            frameworks: a.frameworks,
            env: a.env,
            screenshots: [],
          },
        },
      });
    }

    return { sdk: SDK_AGENTS.length, selfHosted: SELF_HOSTED.length };
  },
});

/** Deletes every demo agent and the rows seeded for it. Real agents are never touched. */
export const remove = internalMutation({
  args: {},
  handler: async (ctx) => {
    const demo = (await ctx.db.query("agents").collect()).filter((a) => a.manifestAgentId?.startsWith(MARKER));
    for (const { _id } of demo) {
      const children = await Promise.all([
        ctx.db.query("agent_pricing").withIndex("by_agent_created", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_tags").withIndex("by_agent", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_stats").withIndex("by_agent", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_stats_daily").withIndex("by_agent_day", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_callers_daily").withIndex("by_agent_day", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_reviews").withIndex("by_agent_created", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_regions_daily").withIndex("by_agent_day_region", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_latency_daily").withIndex("by_agent_day", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_errors_daily").withIndex("by_agent_day_code", (q) => q.eq("agentId", _id)).collect(),
        ctx.db.query("agent_versions").withIndex("by_agent_created", (q) => q.eq("agentId", _id)).collect(),
      ]);
      for (const row of children.flat()) await ctx.db.delete(row._id);
      await ctx.db.delete(_id);
    }
    return { removed: demo.length };
  },
});
