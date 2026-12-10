import { z } from "zod";
import { getSkill, skills, skillText } from "../skills";

export const LoadSkillArgs = z.object({
  plan: z.string().max(240).default("").describe("Write this FIRST. One short sentence: what the user wants and which skill helps (the user reads it)."),
  name: z.string().trim().min(1).max(64).describe("The skill's name, exactly as in your Skills list (e.g. pipeline-creation)."),
});

export type LoadSkillResult = { ok: boolean; text: string; skill?: string };

/** The load_skill tool: returns a skill's instructions; the runtime then binds the skill's tools. Never throws. */
export async function loadSkill(rawArgs: unknown): Promise<LoadSkillResult> {
  const parsed = LoadSkillArgs.safeParse(rawArgs);
  const names = [...skills().keys()].join(", ") || "none";
  if (!parsed.success) return { ok: false, text: `The load_skill call was invalid. Call it again with one of: ${names}.` };
  const s = getSkill(parsed.data.name);
  if (!s) return { ok: false, text: `There is no skill "${parsed.data.name}". Skills: ${names}.` };
  return { ok: true, text: skillText(s), skill: s.name };
}
