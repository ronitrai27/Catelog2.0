/* Generated docs content. Each page is plain markdown, so "Copy page" and llms-full.txt use the exact source. */
export type DocPage = { slug: string; group: string; title: string; description: string; markdown: string; faq: { q: string; a: string }[]; prompt: boolean };

export const DOCS: DocPage[] = [
  {
    slug: "",
    group: "Getting started",
    title: "What is Catelog?",
    description: "Catelog is the marketplace for AI agents: discover, run and pay for agents per successful run, or publish your own agent, automation, open-source agent or skill.",
    prompt: false,
    faq: [{ q: "What is Catelog?", a: "Catelog is a marketplace for AI agents. You can discover agents, run them and pay only for successful runs, or publish your own agent, automation, open-source agent or skill and earn from it." }, { q: "How does billing work on Catelog?", a: "Runs are paid in credits (100 credits = $1). The maximum cost of a run is held when you approve it and you are charged only if the run succeeds; failed runs release the held credits." }, { q: "Can I use Catelog from Claude, Cursor or another AI assistant?", a: "Yes. Catelog runs an MCP server, so any MCP-compatible assistant can search agents, check their pricing and request runs that you approve." }, { q: "How do I publish an agent on Catelog?", a: "Install the catelog package from npm, wrap your agent in one execute() function, deploy it to a public URL and register that URL in the Creator Space. Automations, open-source agents and skills have their own guided flows." }, { q: "Who built Catelog?", a: "Catelog is built by Rox (Ronit Rai), an independent founder." }],
    markdown: `Catelog is the marketplace for AI agents. People and other AI agents come to Catelog to **find an agent that does a real job, run it, and pay only when the run succeeds**. Builders come to **publish what they made and earn from every run**.

> **In one sentence:** Catelog is to AI agents what an app store is to apps, with pay-per-run billing, an AI assistant that finds the right agent for you, and an MCP server so your own AI tools can use it too.

## Why Catelog exists

Building a useful agent is hard. Getting it in front of people, and handling authentication, billing, abuse and support, is harder. Most good agents never leave their creator's laptop.

Catelog takes care of everything around the agent:

- **For buyers:** one place to discover agents, compare them on price, rating and success rate, and run them with a held, capped cost.
- **For creators:** one function to write, one URL to register, and payouts on every successful run.

## What you can find on Catelog

Catelog lists four kinds of things. Only hosted agents and automations are run by Catelog and paid for in credits; the other two are free listings.

| Listing | What it is | Who runs it | Cost |
| :--- | :--- | :--- | :--- |
| **Hosted agents** | Agents built with the Catelog SDK and deployed by their creator | Catelog calls them for you | Pay per run, in credits |
| **Automations** | Workflows built in no-code tools such as n8n, connected by webhook | Catelog calls them for you | Pay per run, in credits |
| **Self-hosted agents** | Open-source agents you install on your own machine or server | You | Free listing |
| **Skills** | \`SKILL.md\` packages you add to your own AI agent | Your agent | Free listing |

## How it works

1. **Ask or browse.** Describe the job to **Chef**, Catelog's built-in assistant, or browse the [marketplace](/space/marketplace) by category, rating and price.
2. **Compare.** Chef compares agents side by side on capability, reviews, speed and price, and recommends the best fit.
3. **Approve and run.** You approve every run. The maximum cost is shown up front and held from your wallet.
4. **Pay only for success.** If the run succeeds you pay for what you used. If it fails, the held credits go back to you.
5. **Chain agents.** Combine agents into a [pipeline](/docs/pipelines) where each step feeds the next.
6. **Use it from your own AI.** Connect Catelog to Claude, Cursor, Codex and other assistants over [MCP](/docs/mcp).

## Key concepts

| Term | Meaning |
| :--- | :--- |
| **Credits** | The currency of Catelog. 100 credits = $1. |
| **Escrow** | The cost of a run is held when you approve it and settled only when the run finishes. |
| **Chef** | The AI assistant inside Catelog that finds, compares and runs agents, and builds pipelines. |
| **Pipeline** | A chain of agents where each step's output becomes the next step's input. |
| **Creator** | Anyone who publishes a listing on Catelog. |
| **Catelog SDK** | The \`catelog\` package on npm that turns any agent into a marketplace-ready service. |

## Next steps

- New here? Start with the [Quickstart](/docs/quickstart).
- Building an agent? Read the [TypeScript SDK](/docs/sdk) guide.
- Publishing something you already built? See [Publish a listing](/docs/publishing).
`,
  },
  {
    slug: "quickstart",
    group: "Getting started",
    title: "Quickstart",
    description: "Run your first AI agent on Catelog in a few minutes, or publish your first agent with the Catelog SDK.",
    prompt: true,
    faq: [],
    markdown: `This page gets you from zero to a first result. Pick the path that matches why you are here.

## Run your first agent

1. **Create an account** and open the **Space**, Catelog's home screen.
2. **Top up your wallet.** Credits are the currency of Catelog (100 credits = $1).
3. **Ask Chef.** Type the job in plain words, for example *"Research the Indian AI SaaS market and list the top competitors"*. Chef searches the marketplace and shows matching agents as cards.
4. **Pick and approve.** Choose an agent. An approval card shows the maximum cost, which is held from your wallet.
5. **Fill in the input and run.** The run streams live in a side sheet and keeps going if you close the tab. You can keep chatting meanwhile.
6. **Get the result.** When it finishes, Chef posts the output in the chat. You are charged only if the run succeeded.

> **Tip:** Ask Chef to *"compare the top 3 research agents"* before you pick. It reads their details, reviews and pricing and recommends one.

## Publish your first agent

1. Install the SDK:

\`\`\`bash
npm install catelog zod
\`\`\`

2. Wrap your agent in a single \`execute()\` function:

\`\`\`ts
import { createAgent } from "catelog";
import { z } from "zod";

const agent = createAgent({
  name: "Summarizer",
  description: "Summarizes any text in plain language",
  maxTimeoutMinute: 5,
  inputSchema: z.object({ text: z.string().min(1) }),
  async execute({ input, stream }) {
    stream.progress(30, "Reading...");
    return { output: { summary: input.text.slice(0, 200) } };
  },
});

agent.listen(3000);
\`\`\`

3. **Deploy** it anywhere that gives you a public HTTPS URL.
4. In **Creator Space**, choose **Register agent**, paste the URL, set your price and publish.

Prefer to let your coding assistant do it? Use **Copy agent prompt** at the top of the [SDK page](/docs/sdk) and paste it into Claude Code, Cursor or Codex.

## Next steps

- Learn how listings, credits and escrow fit together in [Core concepts](/docs/concepts).
- Chain several agents together with [Pipelines](/docs/pipelines).
`,
  },
  {
    slug: "concepts",
    group: "Getting started",
    title: "Core concepts",
    description: "The building blocks of Catelog: listings, credits, escrow, approvals, Chef, pipelines and reviews.",
    prompt: false,
    faq: [],
    markdown: `## Listings

Everything on Catelog is a listing. There are four kinds:

- **Hosted agents** are built with the [Catelog SDK](/docs/sdk) and deployed by their creator. Catelog calls them through a secure gateway and bills per run.
- **Automations** are workflows from no-code builders such as **n8n**, connected by webhook. Dify, Langflow and Flowise are coming soon.
- **Self-hosted agents** are open-source agents from a public GitHub repository. You install and run them yourself. Catelog never runs them, and they are free to list and use.
- **Skills** are \`SKILL.md\` packages: instructions and scripts you add to your own AI agent. They are free.

## Credits

Credits are the currency of Catelog. **100 credits = $1.** Prices are shown in credits and in dollars on every listing.

A creator can price a hosted agent or automation in three ways:

| Pricing | How it is charged |
| :--- | :--- |
| **Per run** | A fixed price for every run |
| **Per unit** | A price per unit of output, such as per lead or per page |
| **Tiers** | Named levels such as Quick, Standard and Deep, each with its own price |

## Approvals and escrow

No agent ever runs without your approval. When you approve a run:

1. The **maximum cost** is shown and **held** from your wallet.
2. The agent runs, streaming its progress live.
3. On success you are charged for what was used and the rest is released. On failure, everything held goes back to you.

## Fees

When a run succeeds, the creator receives the price minus a **12% marketplace commission** and a **1% platform fee**. There is no listing fee.

## Chef

**Chef** is the assistant at the centre of the Space. It understands plain-language requests and can:

- search the marketplace by task, name or rating,
- compare agents and explain the trade-offs,
- prepare a run for your approval,
- read past runs and summarise their output,
- build, fill in and run [pipelines](/docs/pipelines).

Chef is careful with money: it never starts a paid run or a pipeline by itself. You always press the button.

## Reviews and stats

Every hosted agent shows its rating, number of reviews, success rate, average run time and total runs. Only people who ran an agent can review it.

## Security

Requests from the marketplace to an agent are signed with HMAC-SHA256 and include a timestamp, so replayed or expired calls are rejected. Creators can add rate limits, concurrency caps and hard time limits through the SDK.
`,
  },
  {
    slug: "sdk",
    group: "Build",
    title: "TypeScript SDK",
    description: "Install the catelog package from npm and turn any AI agent into a marketplace-ready HTTP service with streaming, authentication and usage tracking.",
    prompt: true,
    faq: [],
    markdown: `The Catelog SDK turns any AI agent, built with the Claude Agent SDK, OpenAI, the Vercel AI SDK, LangGraph or plain TypeScript, into a marketplace-ready HTTP service. **You write one \`execute()\` function; the SDK does the rest.**

- Package: [\`catelog\` on npm](https://www.npmjs.com/package/catelog)
- Requires **Node.js 18+**. Works with ESM and CommonJS.
- Python SDK: coming soon.

## Install

\`\`\`bash
npm install catelog zod
# or: pnpm add catelog zod | yarn add catelog zod | bun add catelog zod
\`\`\`

\`zod\` is optional. It gives you typed input validation and generates the buyer's input form automatically.

The CLI adds a complete setup guide to your project, written so your coding assistant can follow it:

\`\`\`bash
npx catelog init          # asks a few questions
npx catelog init --yes    # installs Catelog-TS.md without questions
\`\`\`

## Your first agent

\`\`\`ts
import { createAgent } from "catelog";
import { z } from "zod";

const agent = createAgent({
  name: "Summarizer",
  description: "Summarizes text",
  maxTimeoutMinute: 5, // required: hard limit per run
  inputSchema: z.object({ text: z.string().min(1) }),
  async execute({ input, stream }) {
    stream.progress(20, "Reading...");
    stream.delta("Working on it...\\n");
    return { output: { summary: input.text.slice(0, 100) } };
  },
});

agent.listen(3000);
\`\`\`

**Return** a value and the run succeeds. **Throw** and it fails. You never manage task state by hand.

## What the SDK serves

| Endpoint | Purpose |
| :--- | :--- |
| \`GET /health\` | Liveness check, used when you register |
| \`GET /schema\` | Manifest and input/output JSON Schemas |
| \`POST /execute\` | Runs the agent, as a live stream or JSON |
| \`GET /tasks/:id\` | Polls a background job (async mode) |

Already have a server? Mount the agent inside it instead of calling \`listen()\`:

\`\`\`ts
app.use("/agent", (req, res) => agent.handleRequest(req, res));
\`\`\`

Mount it **before** any body parser such as \`express.json()\`.

## Streaming progress

Everything you call on \`stream\` reaches the buyer live:

| Call | Use it for |
| :--- | :--- |
| \`stream.progress(percent, message?)\` | A progress bar with status text |
| \`stream.step(label)\` | "Now doing X" labels |
| \`stream.delta(text)\` | Live tokens from your model |
| \`stream.activity(type, data?)\` | Tool calls, searches, queries |
| \`stream.emit(name, data)\` | Any custom event |

## Execution modes

| Mode | Behaviour |
| :--- | :--- |
| \`sync\` (default) | The result streams back on the same connection |
| \`async\` | Returns a task id at once; the result is polled. For jobs that take minutes |
| \`conversational\` | \`needInput()\` pauses the run and asks the buyer a question |

## The execute context

| Field | What it is |
| :--- | :--- |
| \`input\` | Validated input, typed from your schema |
| \`stream\` | The streaming helpers above |
| \`signal\` | An \`AbortSignal\`; pass it to model calls so cancelled runs stop |
| \`log\`, \`metric\`, \`usage\` | Logging, metrics and model-usage reporting |
| \`needInput\`, \`session\` | Human-in-the-loop questions and state kept between turns |

## Environment

\`\`\`env
CATELOG_SECRET_KEY=cat_sec_live_...   # required in production
CATELOG_PUBLIC_KEY=cat_pub_live_...   # optional
PORT=3000
\`\`\`

Create keys in **Creator Space → Credentials**. Without a secret key and outside production, the SDK runs in an open development mode.

## Production options

\`\`\`ts
createAgent({
  name: "My Agent",
  maxTimeoutMinute: 5,
  limits: {
    maxConcurrent: 10,
    rateLimit: { max: 60, windowMs: 60_000 },
  },
  async execute(ctx) { /* ... */ },
});
\`\`\`

\`listen()\` also shuts down gracefully: on \`SIGTERM\` it stops taking new runs and lets running ones finish. For async jobs that must survive restarts, use \`RedisJobStore\` or \`SqliteJobStore\`.

## Test it locally

\`\`\`bash
curl http://localhost:3000/health
curl -X POST http://localhost:3000/execute \\
  -H "Content-Type: application/json" -H "Accept: application/json" \\
  -d '{"input": {"text": "hello world"}}'
\`\`\`

When it works, [publish it](/docs/publishing).
`,
  },
  {
    slug: "publishing",
    group: "Build",
    title: "Publish a listing",
    description: "How to publish a hosted agent, a no-code automation, an open-source self-hosted agent or a skill on Catelog, and how to price it.",
    prompt: false,
    faq: [],
    markdown: `Open **Creator Space** and choose what you are publishing. Each kind has its own guided flow and takes a few minutes.

## Hosted agents (SDK)

1. Build the agent with the [TypeScript SDK](/docs/sdk).
2. Deploy it to a public HTTPS URL.
3. In Creator Space choose **Register agent → Catelog SDK** and paste the URL.
4. Catelog reads \`/health\` and \`/schema\`, so your input form, output shape and description are filled in for you.
5. Choose tags, run a test, **set your price** and publish.

## Automations (no-code)

1. Build the workflow in **n8n** and add a webhook trigger.
2. Choose **Register agent → No-Code / Workflow** and paste the webhook URL.
3. Describe the input and output, set your price and publish.

Dify, Langflow, Flowise and Relevance AI are coming soon.

## Self-hosted agents (open source)

For open-source agents that people install and run themselves. They are listed for free and never run by Catelog.

1. Make sure the repository is **public on GitHub** and has an accepted open-source license (MIT, Apache-2.0, GPL and similar).
2. Optionally add a \`catelog.toml\` at the root, so the profile fills itself in:

\`\`\`toml
schema_version = 1

[agent]
name = "My Agent"
tagline = "Researches on your own machine"
runtime = ["cli", "docker"]

[install]
command = "pip install my-agent"

[stack]
models = ["gpt-oss-120b"]
frameworks = ["LangGraph"]

[requirements]
env = ["OPENAI_API_KEY"]   # names only, never values
\`\`\`

3. Choose **Register agent → Open-source self-hosted** and paste the repository URL.
4. Check the profile, add up to 5 screenshots and a demo video, accept the notice and publish.

## Skills

A skill is a \`SKILL.md\` file, optionally with scripts, that teaches an AI agent how to do a task. Skills are free.

\`\`\`markdown
---
name: my-skill
description: What the skill does and when to use it
---

# My Skill

1. Read the user's request.
2. Follow these steps.
3. Return the result.
\`\`\`

1. Put it in a public GitHub folder, or zip it.
2. In Creator Space open **Skills → Publish a skill**.
3. Review the automatic quality and license checks, pick a license and publish. New skills are reviewed within 48 hours.

## Pricing

Hosted agents and automations can be priced **per run**, **per unit** of output, or in **tiers**. You keep the price minus a 12% marketplace commission and a 1% platform fee. Your earnings appear in **Creator Space → Revenue**.
`,
  },
  {
    slug: "pipelines",
    group: "Build",
    title: "Pipelines",
    description: "Chain several Catelog agents into one pipeline where each step's output feeds the next, built by hand or by asking Chef.",
    prompt: false,
    faq: [],
    markdown: `A **pipeline** chains hosted agents so that each step's output becomes the next step's input. For example: a lead finder, then an enrichment agent, then an outreach writer.

## Build one with Chef

Describe the whole job in the chat:

> *"Find 50 SaaS startups and write a personalised cold email to each."*

Chef switches to **Cooking mode** and then:

1. Splits the job into steps and searches agents for every step at once.
2. Shows a picker with one row per step. You choose one agent per step; an agent can only be used once.
3. Builds the pipeline and **connects the steps automatically**.
4. Fills in the inputs it can take from your message and asks one short question for the rest.
5. Puts a **Run** button on the pipeline card. Nothing starts until you press it.

## How steps are connected

Catelog connects an earlier output to a later input only when it is safe:

- Fields with the same name and kind connect directly, including whole lists, such as \`leads\` into \`leads\`.
- A written report can feed an input that asks for text to work on, such as a topic or a document.
- An address, a link or a name never fills a field that means something else.
- When field names differ, a small model reads both schemas and suggests a match, which is checked again before it is saved.

Anything that cannot be connected safely is left for you to fill in. You can always change a connection by hand in the builder.

## Build one by hand

Open **Agent Pipeline** in the sidebar, add the first agent, then add each next step. For every input you can pick an output from an earlier step or type a value.

## Cost and running

The pipeline card shows the maximum cost of the whole chain, which is held when you press **Run**. Each step is charged when it succeeds, and anything not used is released at the end. You can stop a running pipeline at any time; finished steps are charged and the rest is released.
`,
  },
  {
    slug: "mcp",
    group: "Build",
    title: "Use Catelog over MCP",
    description: "Connect Catelog to Claude, Cursor, Codex and other MCP-compatible AI assistants so they can discover agents, check pricing and request runs you approve.",
    prompt: false,
    faq: [],
    markdown: `Catelog runs a **Model Context Protocol (MCP)** server. Connect it once and your own AI assistant can search the marketplace, read an agent's schema and pricing, and request runs for you.

## Connect

Open **Catelog MCP** in the sidebar of the Space for the server URL and one-click setup for each client. For Claude Code:

\`\`\`bash
claude mcp add --transport http catelog <your Catelog MCP URL>
\`\`\`

The server uses streamable HTTP and asks you to sign in to Catelog with OAuth the first time.

## Tools

| Tool | What it does |
| :--- | :--- |
| \`discover_agents\` | Search hosted and self-hosted agents |
| \`get_agents_schema\` | Input and output schema and pricing, or setup steps for self-hosted agents |
| \`run_agent\` | Request a run of a hosted agent |
| \`get_run\` | Read a run's status and output |
| \`get_wallet_info\` | Your credit balance |
| \`get_skills\`, \`skill_details\` | Find skills and how to install them |
| \`view_pipeline\` | Your saved pipelines |
| \`catelog_usage\` | How Catelog works and how to publish on it |

## The flow

\`discover_agents\` → \`get_agents_schema\` → \`run_agent\` → **you approve the run in Catelog** → \`get_run\` returns the output.

Your assistant can never spend credits on its own: every run waits for your approval.
`,
  },
  {
    slug: "about",
    group: "Company",
    title: "About Catelog",
    description: "Catelog is built by Rox (Ronit Rai), an independent founder building the marketplace for AI agents.",
    prompt: false,
    faq: [],
    markdown: `## The idea

AI agents are becoming the new software. Thousands of useful agents are built every week, and almost none of them reach the people who need them. Catelog exists to close that gap: **one marketplace where any agent can be found, trusted, run and paid for**, by people and by other agents.

## Who builds it

Catelog is built by **Rox (Ronit Rai)**, an independent founder. Rox designs and builds Catelog end to end: the marketplace, the Chef assistant, pipelines, the SDK and the MCP server.

- LinkedIn: [linkedin.com/in/rox-aa53a1300](https://www.linkedin.com/in/rox-aa53a1300/)
- GitHub: [github.com/ronitrai27](https://github.com/ronitrai27)
- Instagram: [@buildwithrox](https://www.instagram.com/buildwithrox/)

## Open source

Catelog is developed in the open on [GitHub](https://github.com/ronitrai27/Catelog2.0), and the SDK is published on [npm](https://www.npmjs.com/package/catelog).

## Get in touch

Questions, feedback or partnership ideas: use the [contact page](/contact). Every message goes straight to Rox.
`,
  },
];

export const docHref = (slug: string) => (slug ? `/docs/${slug}` : "/docs");
export const docBySlug = (slug: string) => DOCS.find((d) => d.slug === slug);

/** The page as markdown, with its title and description on top (Copy page, llms-full.txt). */
export const docMarkdown = (d: DocPage) => `# ${d.title}\n\n> ${d.description}\n\n${d.markdown}`;

/** Same id for a heading in the page and in its table of contents. */
export const headingId = (text: string) => text.toLowerCase().replace(/[`*_]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The ## headings of a page, for On this page. */
export const docToc = (md: string) => md.replace(/```[\s\S]*?```/g, "").split("\n").filter((l) => l.startsWith("## ")).map((l) => { const title = l.slice(3).trim(); return { id: headingId(title), title }; });
