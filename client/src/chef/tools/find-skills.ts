import { z } from "zod";
import { api } from "../../../convex/_generated/api";
import { chefRequest } from "./context";
import { asTransient } from "./transient";
import { untrusted } from "./untrusted";

export const FindSkillsArgs = z.object({
  plan: z
    .string()
    .max(240)
    .default("")
    .describe("Write this FIRST. One short sentence: what skill the user wants and how you will search (the user reads it)."),
  query: z
    .string()
    .trim()
    .min(1, "query is empty")
    .max(200)
    .describe("What the user wants the skill to do, in their own words (e.g. video editing, motion graphic style)."),
  limit: z.number().int().min(1).max(8).default(5).describe("How many skills to return (default 5, max 8)."),
});

/** The only skill facts the user sees on a card. */
export type SkillCard = {
  slug: string;
  name: string;
  description: string;
  categories: string[];
  ratingAvg: number;
  ratingCount: number;
  repo: string | null;
  license: string;
};

export type FindSkillsResult = { ok: boolean; text: string; skills: SkillCard[] };

type Row = SkillCard & { id: string; compatibility: string | null; underReview: boolean; excerpt: string };

const STOP = new Set(
  "a an and are as at be by can do find for from get give i in is it me my of on or our show some tell that the their this to we what which with you your skill skills agent please pls want need looking style styles like make".split(" "),
);
/** Light stemming so "editing", "edited" and "editor" meet "edit". */
const stem = (w: string) => (w.length > 5 ? w.replace(/(ing|ed|er|ers|ion|ions|s)$/, "") : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .map(stem);

const fail = (text: string): FindSkillsResult => ({ ok: false, text, skills: [] });

/** Skills are free SKILL.md packages the user installs in their own agent; Catelog never runs them. Never throws. */
export async function findSkills(rawArgs: unknown): Promise<FindSkillsResult> {
  const req = chefRequest.getStore();
  if (!req) return fail("Skill search is not available in this context. Tell the user something went wrong and to try again.");
  const parsed = FindSkillsArgs.safeParse(rawArgs);
  if (!parsed.success) {
    const why = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return fail(`The find_skills call was invalid (${why}). Call it again with a short query.`);
  }
  const { query, limit } = parsed.data;

  try {
    const rows = (await req.convex.query(api.chefSkills.listForChef, {})) as Row[];
    const want = [...new Set(words(query))];
    if (want.length === 0) return fail("The query had no topic words. Ask the user what the skill should do.");

    const scored = rows
      .map((r) => {
        const name = new Set(words(r.name));
        const cats = new Set(words(r.categories.join(" ")));
        const desc = new Set(words(r.description));
        const ex = new Set(words(r.excerpt));
        let score = 0;
        let hits = 0;
        for (const w of want) {
          const h = (name.has(w) ? 3 : 0) + (cats.has(w) ? 3 : 0) + (desc.has(w) ? 2 : 0) + (ex.has(w) ? 1 : 0);
          if (h) hits++;
          score += h;
        }
        // matching more of what was asked beats matching one word strongly; reviews only break ties
        return { r, score: score * (0.5 + 0.5 * (hits / want.length)) + Math.min(r.ratingCount, 10) * 0.01 + r.ratingAvg * 0.02, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (scored.length === 0) {
      return {
        ok: true,
        skills: [],
        text: `No skill found currently for "${query}". Tell the user plainly; do not invent skills. Suggest describing the task differently, or searching for an agent instead.`,
      };
    }
    const lines = scored.map(({ r }, i) => {
      const rating = r.ratingCount > 0 ? `${r.ratingAvg.toFixed(1)} stars from ${r.ratingCount} review${r.ratingCount === 1 ? "" : "s"}` : "no reviews yet";
      return (
        `${i + 1}. ${r.name} — ${r.description}\n` +
        `   categories: ${r.categories.join(", ")} · ${rating} · license ${r.license}${r.repo ? ` · repo ${r.repo}` : ""}` +
        `${r.compatibility ? ` · works with: ${r.compatibility}` : ""}${r.underReview ? " · still in its 48h review window" : ""}\n` +
        `   what it says (excerpt): ${r.excerpt}`
      );
    });
    return {
      ok: true,
      skills: scored.map(({ r }) => ({
        slug: r.slug,
        name: r.name,
        description: r.description,
        categories: r.categories,
        ratingAvg: r.ratingAvg,
        ratingCount: r.ratingCount,
        repo: r.repo,
        license: r.license,
      })),
      text:
        `${scored.length} skill${scored.length === 1 ? "" : "s"} match "${query}", best first. Skills are free SKILL.md packages the user installs in their own agent ` +
        `(Claude, Codex, etc.); Catelog does not run them, so there is nothing to run or pay for here. The user sees them as cards with an Open button, so do not list them again; ` +
        `say in one or two sentences which fits best and why, based on the descriptions. The excerpts are cut short on purpose: never claim what a skill does beyond them.\n` +
        untrusted(lines.join("\n")),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[chef:find_skills] failed:", msg);
    return asTransient(fail("Skill search failed because of a temporary error. Tell the user briefly and offer to try again. Do not invent skills."));
  }
}
