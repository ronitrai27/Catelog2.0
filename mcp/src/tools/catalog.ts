import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";
import { callBackend } from "../backend.js";
import { config } from "../config.js";

/** Skills, the user's pipelines, and a guide to Catelog itself. All read-only and free. */

type SkillCard = {
  slug: string;
  name: string;
  description: string;
  categories: string[];
  license: string;
  rating: number;
  ratingCount: number;
  underReview: boolean;
  sourceUrl: string | null;
};

type SkillDetails = SkillCard & {
  version: string | null;
  compatibility: string | null;
  allowedTools: string | null;
  source: { type: "github"; repoUrl: string; branch: string; path: string } | { type: "zip"; packageUrl: string | null };
  fileCount: number;
  skillMd: string;
  skillMdTruncated: boolean;
};

type PipelineList = { ok: true; pipelines: { id: string; name: string; stepCount: number; updatedAt: number }[] };
type PipelineView = { ok: true; pipeline: { id: string; name: string; ready: boolean; maxCredits: number | null; text: string; steps: unknown[] } };
type Fail = { ok: false; code: string; message: string };

const fail = (text: string) => ({ isError: true as const, content: [{ type: "text" as const, text }] });
const userOf = (ctx: ServerContext) => {
  const id = ctx.http?.authInfo?.extra?.userId;
  return typeof id === "string" ? id : null;
};

/** What `catelog_usage` explains, one entry per topic. Plain facts about the product, kept short. */
const USAGE: Record<string, string> = {
  overview: [
    "# What Catelog is",
    "Catelog is a marketplace for AI agents. People find, compare and run agents, chain them into pipelines, and install agent skills.",
    "There are three kinds of listing:",
    "1. CLOUD agents: run on Catelog for credits (100 credits = $1). Every run is approved by the user with its maximum cost shown; credits are held in escrow and charged only if the run succeeds. Run them from the web app or with run_agent here.",
    "2. SELF-HOSTED agents: free open-source agents (code reviewers, assistants, long-running bots) listed with their GitHub repository and setup guide. Catelog never hosts or runs them: you install them on your own machine.",
    "3. AGENT SKILLS: free SKILL.md folders that teach an AI assistant a workflow. Catelog lists them with their source; you install them yourself.",
    "Creators publish agents in Agent Space and earn from every successful run of a cloud agent.",
    `Web app: ${config.webUrl}`,
    "Other topics: sdk, self_hosted, workflows, skills, pipelines, mcp.",
  ].join("\n"),
  sdk: [
    "# Publish a cloud agent with the Catelog SDK",
    "The SDK turns your agent into a web service that follows Catelog's agent protocol: GET /health, GET /schema (input and output schema), POST /execute (sync, async or streaming), GET /tasks/:id (progress of async runs).",
    "TypeScript: `pnpm add catelog zod`   Python: `pip install catelog`",
    "Minimal TypeScript agent:",
    "```ts",
    'import { createAgent } from "catelog";',
    'const agent = createAgent({ name: "Greeter Agent", async execute({ input }) { return { reply: `Hello, ${(input as any).prompt}` }; } });',
    "agent.listen(3000);",
    "```",
    "- Describe input and output with Zod (TypeScript) or Pydantic (Python): Catelog builds the run form from them.",
    "- Use mode \"async\" for work over about 15 seconds (research, scraping, audits); stream progress with the `stream` helpers.",
    "- It works with OpenAI, the Claude Agent SDK, LangGraph, LangChain, CrewAI, the Vercel AI SDK or plain code.",
    "To publish:",
    `1. Deploy the agent to a public HTTPS URL. 2. Open Agent Space (${config.webUrl}/space/creator) and register it with that URL. 3. Catelog dry-runs it with a test token. 4. Set its price (per run, per unit or tiered) and write its description. 5. Publish it to the marketplace.`,
  ].join("\n"),
  self_hosted: [
    "# List a self-hosted (open-source) agent",
    "For agents people run on their own machine (autonomous or long-running agents, bots with their own credentials).",
    `1. In Agent Space (${config.webUrl}/space/creator), choose Open source. 2. Submit the public GitHub repository. 3. Fill in the profile: runtime, frameworks, install command, environment variables and a setup guide. 4. Add screenshots or a demo video. 5. Accept the listing terms.`,
    "The listing is free. Catelog shows the repository, setup steps, ratings and reviews, but never hosts, runs or charges for it.",
  ].join("\n"),
  workflows: [
    "# Publish an automation or workflow (no code)",
    "If the agent is already a workflow in a visual builder, connect its webhook instead of writing code.",
    "n8n is supported today (Dify, Langflow and Flowise are coming).",
    `1. Publish the workflow with a Webhook node and copy its Production URL (not the Test URL). 2. In Agent Space (${config.webUrl}/space/creator) choose No-Code / Workflow and paste the URL. 3. Catelog calls it with a marketplace key header and checks the reply. 4. Set the price and publish. It then runs like any cloud agent.`,
  ].join("\n"),
  skills: [
    "# Agent skills",
    "A skill is a folder with a SKILL.md (name, description, instructions) plus any files it needs. AI assistants such as Claude Code load it when a task matches.",
    "Find skills with get_skills and read one with skill_details.",
    "Install: copy the folder that holds SKILL.md from the skill's source into your assistant's skills folder (for Claude Code: `.claude/skills/<skill-name>/` in a project, or `~/.claude/skills/<skill-name>/` for all projects).",
    `Publish a skill: in Agent Space (${config.webUrl}/space/creator/skills), submit a GitHub repository path or a ZIP that contains SKILL.md. It runs through automatic checks and a short review, then appears in the marketplace. Skills are free listings.`,
  ].join("\n"),
  pipelines: [
    "# Pipelines",
    "A pipeline chains cloud agents so each one's output feeds the next (for example: find leads, enrich them, write outreach).",
    `Build one in the Pipeline builder (${config.webUrl}/space/pipeline) or ask Chef, Catelog's chat assistant, to build it. Inputs are wired from earlier steps automatically; anything left over is filled in by the user.`,
    "A run holds the maximum cost of all steps up front, charges each step only for what it delivers, and returns the rest.",
    "Read the user's saved pipelines with view_pipeline. Self-hosted agents can't be pipeline steps.",
  ].join("\n"),
  mcp: [
    "# Using Catelog from an AI assistant (this server)",
    "Tools: discover_agents, get_agents_schema, run_agent, get_run, get_wallet_info, get_skills, skill_details, view_pipeline, catelog_usage.",
    "Run flow: discover_agents -> get_agents_schema -> run_agent -> the user approves in Catelog -> get_run returns the output.",
    "Only cloud agents can be run. The assistant can never approve a run itself; the user approves it (or sets an auto-approve limit).",
  ].join("\n"),
};

export function registerCatalogTools(server: McpServer) {
  server.registerTool(
    "get_skills",
    {
      description:
        "Search Catelog's agent skills: free SKILL.md folders that teach an AI assistant a workflow (Catelog lists them, it never runs them). " +
        "Use it when the user wants a skill, a reusable workflow or instructions for their own assistant. " +
        "Returns slug, name, description, categories, license, rating and source link. Call skill_details with a slug for the full SKILL.md and install steps. " +
        "Leave `query` empty to browse. Read-only and free.",
      inputSchema: z.object({
        query: z.string().max(200).optional().describe("What the skill should help with, in plain words. Omit to browse."),
        category: z.string().max(50).optional().describe("Optional category from a previous result's `categories`."),
        limit: z.number().int().min(1).max(25).optional().describe("Max skills to return. Default 10."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, category, limit }) => {
      try {
        const skills = await callBackend<SkillCard[]>("/mcp/skills", { query, category, limit });
        if (!skills.length) {
          return { content: [{ type: "text", text: "No skills matched. Try other words, or call again with no query to browse." }], structuredContent: { skills: [] } };
        }
        const text = skills
          .map(
            (s, i) =>
              `${i + 1}. ${s.name}  [slug: ${s.slug}]${s.underReview ? "  (under review)" : ""}\n` +
              `   ${s.description}\n` +
              `   Categories: ${s.categories.join(", ") || "none"} | License: ${s.license} | Rating: ${s.rating.toFixed(1)} (${s.ratingCount})` +
              `${s.sourceUrl ? `\n   Source: ${s.sourceUrl}` : ""}`,
          )
          .join("\n\n");
        return {
          content: [{ type: "text", text: `${skills.length} skill(s) found:\n\n${text}\n\nNext: skill_details with a slug for its SKILL.md and how to install it.` }],
          structuredContent: { skills },
        };
      } catch (e) {
        console.error("get_skills failed:", e);
        return fail("Could not search skills right now.");
      }
    },
  );

  server.registerTool(
    "skill_details",
    {
      description:
        "Get one Catelog skill in full: its SKILL.md instructions, source (GitHub path or ZIP), license, compatibility and how to install it. " +
        "Pass a slug from get_skills. Read-only and free.",
      inputSchema: z.object({ slug: z.string().min(1).max(100).describe("Skill slug from get_skills.") }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ slug }) => {
      try {
        const r = await callBackend<{ found: false } | { found: true; skill: SkillDetails }>("/mcp/skill-details", { slug });
        if (!r.found) return fail(`No skill with slug "${slug}". Use get_skills to find valid slugs.`);
        const s = r.skill;
        const where =
          s.source.type === "github"
            ? `GitHub: ${s.source.repoUrl} (branch ${s.source.branch}, folder ${s.source.path || "repository root"})`
            : `ZIP package${s.source.packageUrl ? `: ${s.source.packageUrl}` : ""}`;
        const text = [
          `## ${s.name}  [slug: ${s.slug}]${s.underReview ? "  (under review)" : ""}`,
          s.description,
          `License: ${s.license}${s.version ? ` | Version: ${s.version}` : ""} | Files: ${s.fileCount} | Rating: ${s.rating.toFixed(1)} (${s.ratingCount})`,
          s.compatibility ? `Compatibility: ${s.compatibility}` : "",
          s.allowedTools ? `Allowed tools: ${s.allowedTools}` : "",
          `Source: ${where}`,
          "Install: copy the folder that holds SKILL.md into your assistant's skills folder (Claude Code: `.claude/skills/" + s.name + "/`, or `~/.claude/skills/" + s.name + "/` for every project).",
          "",
          `SKILL.md${s.skillMdTruncated ? " (truncated)" : ""}:`,
          s.skillMd,
        ]
          .filter((l) => l !== "")
          .join("\n");
        return { content: [{ type: "text", text }], structuredContent: s };
      } catch (e) {
        console.error("skill_details failed:", e);
        return fail("Could not load that skill right now.");
      }
    },
  );

  server.registerTool(
    "view_pipeline",
    {
      description:
        "Read the signed-in user's saved Catelog pipelines (chains of agents where each output feeds the next). " +
        "Without `pipeline_id`: lists their pipelines (id, name, step count). With `pipeline_id`: that pipeline's steps, " +
        "which inputs come from earlier steps, what the user set, what is still missing, whether it is ready to run, and its maximum cost. " +
        "Read-only and free: it never edits or runs a pipeline.",
      inputSchema: z.object({
        pipeline_id: z.string().min(1).max(64).optional().describe("A pipeline id from a previous view_pipeline list. Omit to list them."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ pipeline_id }, ctx) => {
      const userId = userOf(ctx);
      if (!userId) return fail("Not authenticated.");
      try {
        if (!pipeline_id) {
          const r = await callBackend<PipelineList | Fail>("/mcp/pipelines", { userId });
          if (!r.ok) return fail(r.message);
          if (!r.pipelines.length) {
            return { content: [{ type: "text", text: `The user has no saved pipelines yet. They can build one at ${config.webUrl}/space/pipeline or ask Chef in the web app.` }], structuredContent: r };
          }
          const text = r.pipelines
            .map((p, i) => `${i + 1}. ${p.name}  [id: ${p.id}]  ${p.stepCount} step${p.stepCount === 1 ? "" : "s"} · edited ${new Date(p.updatedAt).toISOString().slice(0, 10)}`)
            .join("\n");
          return { content: [{ type: "text", text: `${r.pipelines.length} saved pipeline(s):\n\n${text}\n\nCall view_pipeline with an id to see its steps.` }], structuredContent: r };
        }
        const r = await callBackend<PipelineView | Fail>("/mcp/pipelines", { userId, pipelineId: pipeline_id });
        if (!r.ok) return fail(r.code === "NOT_FOUND" ? "Pipeline not found. Call view_pipeline without an id to list the user's pipelines." : r.message);
        return {
          content: [{ type: "text", text: `${r.pipeline.text}\n\nOpen it: ${config.webUrl}/space/pipeline?p=${encodeURIComponent(r.pipeline.id)}` }],
          structuredContent: r.pipeline,
        };
      } catch (e) {
        console.error("view_pipeline failed:", e);
        return fail("Could not load pipelines right now.");
      }
    },
  );

  server.registerTool(
    "catelog_usage",
    {
      description:
        "Explains Catelog itself: what it is and its three kinds of listing (cloud agents, self-hosted agents, skills), how to build and " +
        "publish an agent with the Catelog SDK, how to list a self-hosted open-source agent, how to publish an n8n automation/workflow, " +
        "how agent skills work, how pipelines work, and how this MCP server is used. Call it when the user asks how Catelog works or how to " +
        "publish something on it. Read-only and free.",
      inputSchema: z.object({
        topic: z
          .enum(["overview", "sdk", "self_hosted", "workflows", "skills", "pipelines", "mcp", "all"])
          .optional()
          .describe("Which part to explain. Default overview; `all` returns every topic."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ topic }) => {
      const t = topic ?? "overview";
      const text = t === "all" ? Object.values(USAGE).join("\n\n---\n\n") : USAGE[t];
      return { content: [{ type: "text", text }] };
    },
  );
}
