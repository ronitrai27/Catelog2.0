import { ConvexError } from "convex/values";
import { query } from "./_generated/server";

/** What is left of a SKILL.md after its frontmatter, cut short: the chef never reads a whole skill file. */
function head(md: string, n: number): string {
  const body = md.replace(/^---[\s\S]*?\n---\s*/, "").replace(/[#*`>_]/g, " ").replace(/\s+/g, " ").trim();
  return body.length > n ? `${body.slice(0, n - 1)}…` : body;
}

/**
 * The skills the chef can search: published ones and ones still in their review window (removed ones are left out).
 * Slim public fields only; SKILL.md comes as a short excerpt, never in full.
 */
export const listForChef = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in first." });
    const rows = await ctx.db.query("skills").take(500);
    return rows
      .filter((s) => s.status !== "removed")
      .map((s) => ({
        id: s._id as string,
        slug: s.slug,
        name: s.name,
        description: s.description.length > 300 ? `${s.description.slice(0, 299)}…` : s.description,
        categories: s.categories,
        license: s.license,
        compatibility: s.compatibility ? s.compatibility.slice(0, 120) : null,
        repo: s.source.type === "github" ? s.source.repoFullName : null,
        underReview: s.status === "under_review",
        ratingAvg: s.ratingAvg ?? 0,
        ratingCount: s.ratingCount ?? 0,
        excerpt: head(s.skillMd, 300),
      }));
  },
});
