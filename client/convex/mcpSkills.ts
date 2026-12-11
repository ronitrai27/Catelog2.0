import { internalQuery } from "./_generated/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";

/** Agent skills for the MCP server: free listings (a SKILL.md folder), never run by Catelog. Public fields only. */

const MAX_LIMIT = 25;
const SKILL_MD_CHARS = 12_000;

async function live(ctx: { db: any }): Promise<Doc<"skills">[]> {
  const out: Doc<"skills">[] = [];
  for (const status of ["published", "under_review"] as const) {
    out.push(...(await ctx.db.query("skills").withIndex("by_status_reviewEndsAt", (q: any) => q.eq("status", status)).take(500)));
  }
  return out;
}

const sourceUrl = (s: Doc<"skills">) =>
  s.source.type === "github" ? `${s.source.repoUrl}/tree/${s.source.branch}${s.source.path ? `/${s.source.path}` : ""}` : (s.source.packageUrl ?? null);

/** Live skills ranked by a free-text query (name counts most), optionally one category. */
export const search = internalQuery({
  args: { query: v.optional(v.string()), category: v.optional(v.string()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 10), 1), MAX_LIMIT);
    const terms = (args.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const cat = args.category?.trim().toLowerCase();
    return (await live(ctx))
      .filter((s) => !cat || s.categories.map((c) => c.toLowerCase()).includes(cat))
      .map((s) => {
        const name = s.name.toLowerCase();
        const hay = `${name} ${s.slug} ${s.description.toLowerCase()} ${s.categories.join(" ").toLowerCase()}`;
        let score = 0;
        for (const t of terms) score += name.includes(t) ? 3 : hay.includes(t) ? 1 : 0;
        return { s, score };
      })
      .filter((x) => terms.length === 0 || x.score > 0)
      .sort((a, b) => b.score - a.score || (b.s.ratingAvg ?? 0) - (a.s.ratingAvg ?? 0))
      .slice(0, limit)
      .map(({ s }) => ({
        slug: s.slug,
        name: s.name,
        description: s.description,
        categories: s.categories,
        license: s.license,
        rating: s.ratingAvg ?? 0,
        ratingCount: s.ratingCount ?? 0,
        underReview: s.status === "under_review",
        sourceUrl: sourceUrl(s),
      }));
  },
});

/** One skill in full: its SKILL.md (capped), where it comes from and how to install it. */
export const details = internalQuery({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const s = await ctx.db.query("skills").withIndex("by_slug", (q) => q.eq("slug", slug.trim().toLowerCase())).first();
    if (!s || (s.status !== "published" && s.status !== "under_review")) return null;
    return {
      slug: s.slug,
      name: s.name,
      description: s.description,
      categories: s.categories,
      license: s.license,
      version: s.version ?? null,
      compatibility: s.compatibility ?? null,
      allowedTools: s.allowedTools ?? null,
      rating: s.ratingAvg ?? 0,
      ratingCount: s.ratingCount ?? 0,
      underReview: s.status === "under_review",
      source: s.source.type === "github" ? { type: "github", repoUrl: s.source.repoUrl, branch: s.source.branch, path: s.source.path } : { type: "zip", packageUrl: s.source.packageUrl ?? null },
      sourceUrl: sourceUrl(s),
      fileCount: s.fileCount,
      skillMd: s.skillMd.slice(0, SKILL_MD_CHARS),
      skillMdTruncated: s.skillMd.length > SKILL_MD_CHARS,
    };
  },
});
