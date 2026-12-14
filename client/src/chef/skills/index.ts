import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { AIMessage, type BaseMessage, ToolMessage } from "@langchain/core/messages";

/**
 * Chef's skills: know-how loaded only when a task needs it (LangChain's "skills" pattern, progressive disclosure).
 *  - Each skill is `chef/skills/<name>/SKILL.md` in the Agent Skills format (frontmatter: name, description, allowed-tools).
 *  - Chef's system prompt carries only each skill's name and description (`skillsPromptList`).
 *  - `load_skill` puts the body into the conversation as a tool result, so it is cached with the history afterwards.
 *  - A skill's `allowed-tools` are bound to the model only once the skill is loaded (`toolsFor`), and refused at
 *    run time otherwise. Everything else Chef can do stays available in every mode.
 * Read from disk once per process. On Vercel the files ship with the route through `outputFileTracingIncludes`.
 */

export type Skill = { name: string; description: string; allowedTools: string[]; body: string };

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Parses one SKILL.md. Throws with the file and the reason on anything invalid: a broken skill must fail at boot. */
export function parseSkill(text: string, file = "SKILL.md"): Skill {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`${file}: missing the --- frontmatter --- block`);
  const fields: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  const name = fields.name ?? "";
  const description = fields.description ?? "";
  if (!NAME.test(name) || name.length > 64) throw new Error(`${file}: name must be 1-64 lowercase letters, digits and single hyphens`);
  if (!description || description.length > 1024) throw new Error(`${file}: description must be 1-1024 characters`);
  const allowedTools = (fields["allowed-tools"] ?? "").split(/\s+/).filter(Boolean);
  return { name, description, allowedTools, body: m[2].trim() };
}

/** Where the skill folders are. CHEF_SKILLS_DIR overrides (tests); otherwise next to this file in the source tree. */
function skillsDir(): string {
  return process.env.CHEF_SKILLS_DIR ?? path.join(process.cwd(), "src", "chef", "skills");
}

let cache: Map<string, Skill> | undefined;

/** Every skill, by name. Loaded once; a folder name must match its skill's name. */
export function skills(): Map<string, Skill> {
  if (cache) return cache;
  const dir = skillsDir();
  const out = new Map<string, Skill>();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(dir, entry.name, "SKILL.md");
    if (!existsSync(file)) continue;
    const s = parseSkill(readFileSync(file, "utf8"), file);
    if (s.name !== entry.name) throw new Error(`${file}: name "${s.name}" must match its folder "${entry.name}"`);
    out.set(s.name, s);
  }
  cache = out;
  return out;
}

export const getSkill = (name: string) => skills().get(name);

/** Tools that belong to a skill: hidden and refused until that skill is loaded. */
export function gatedTools(): Map<string, string> {
  const owner = new Map<string, string>();
  for (const s of skills().values()) for (const t of s.allowedTools) owner.set(t, s.name);
  return owner;
}

/** Whether `tool` may be bound / run with these skills loaded. Tools no skill owns are always allowed. */
export function toolAllowed(tool: string, loaded: readonly string[]): boolean {
  const owner = gatedTools().get(tool);
  return !owner || loaded.includes(owner);
}

/** The level-1 list for the system prompt: names and descriptions only. Stable text, so the prompt cache holds. */
export function skillsPromptList(): string {
  const list = [...skills().values()];
  if (list.length === 0) return "";
  return [
    "Skills (extra know-how and tools, loaded on demand):",
    ...list.map((s) => `- ${s.name}: ${s.description}`),
    "When the user's request matches a skill, call load_skill with its name FIRST, then follow it. A skill already loaded in this conversation does not need loading again.",
  ].join("\n");
}

/** What load_skill hands the model: the body, under a short header. */
export const skillText = (s: Skill) => `Loaded skill: ${s.name}\n\n${s.body}`;

/** Whether the skill's instructions are already among these messages, so a second copy would only cost context. */
export const hasSkillText = (messages: readonly BaseMessage[], name: string): boolean =>
  messages.some((m) => m.type === "tool" && typeof m.content === "string" && m.content.startsWith(`Loaded skill: ${name}\n`));

/**
 * The exchange a model-made load_skill call would leave in the history, written by code instead (the guard's fast
 * path into pipeline mode): no extra model round trip, and the history looks exactly as if Chef had loaded it.
 */
export function preloadMessages(name: string, callId: string): [AIMessage, ToolMessage] {
  const s = getSkill(name);
  if (!s) throw new Error(`unknown skill ${name}`);
  return [
    new AIMessage({ content: "", tool_calls: [{ id: callId, name: "load_skill", args: { name }, type: "tool_call" }] }),
    new ToolMessage({ content: skillText(s), tool_call_id: callId, name: "load_skill" }),
  ];
}

/** The skill that comes with pipeline (cooking) mode. */
export const PIPELINE_SKILL = "pipeline-creation";
