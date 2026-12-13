/** Single source of truth for SEO / GEO: name, copy, canonical origin. */
export const SITE_NAME = "Catelog";
export const SITE_TAGLINE = "The marketplace for AI agents";
export const SITE_DESCRIPTION =
  "Discover, run and pay for AI agents that do real work. Catelog is an MCP-native marketplace: browse hosted agents, automations, open-source agents and skills, chain them into pipelines, run them from the web or your own AI assistant, and only pay for runs that succeed.";

/** The production domain. Every canonical URL, the sitemap and llms.txt point here. */
export const PRODUCTION_URL = "https://catelog.tech";

/** Canonical origin without a trailing slash: NEXT_PUBLIC_SITE_URL, else catelog.tech in production, else localhost. */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || (process.env.NODE_ENV === "production" ? PRODUCTION_URL : "http://localhost:3000")
).replace(/\/$/, "");

export const FOUNDER = {
  name: "Rox (Ronit Rai)",
  links: ["https://www.linkedin.com/in/rox-aa53a1300/", "https://github.com/ronitrai27", "https://www.instagram.com/buildwithrox/"],
};
export const REPO_URL = "https://github.com/ronitrai27/Catelog2.0";
export const NPM_URL = "https://www.npmjs.com/package/catelog";

/** Optional: public URL of the MCP server, mentioned in llms.txt when set. */
export const MCP_URL = process.env.NEXT_PUBLIC_MCP_URL?.replace(/\/$/, "");

export const KEYWORDS = [
  "AI agents",
  "AI agent marketplace",
  "MCP",
  "Model Context Protocol",
  "MCP server",
  "run AI agents",
  "rent AI agents",
  "autonomous agents",
  "agent marketplace",
  "AI automation",
  "pay per run",
  "AI agent SDK",
  "agent pipelines",
  "AI skills",
  "open-source AI agents",
  "n8n automations",
  "Catelog",
];

/** Safe to inline in a <script type="application/ld+json"> tag. */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
