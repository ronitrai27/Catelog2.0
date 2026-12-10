/**
 * The picker sends exactly this message, so a click maps to one agent by name and never goes through the
 * model's wording. Client-safe: no server imports.
 */
export function selectionMessage(name: string): string {
  return `Selected agent: "${name}"`;
}
export function parseSelection(text: string): string | null {
  const m = /^\s*selected agent:\s*"(.+)"\s*$/i.exec(text);
  return m ? m[1].trim() : null;
}

/** What the pipeline picker sends: one agent per step, in run order, with slugs so the build never guesses. */
export type PipelinePick = { name: string; slug: string };
const PIPE_HEAD = "Selected for the pipeline:";
export function pipelineSelectionMessage(picks: PipelinePick[]): string {
  return [PIPE_HEAD, ...picks.map((p, i) => `${i + 1}. "${p.name}" (${p.slug})`)].join("\n");
}
export function parsePipelineSelection(text: string): PipelinePick[] | null {
  if (!text.trimStart().toLowerCase().startsWith(PIPE_HEAD.toLowerCase())) return null;
  const picks = [...text.matchAll(/^\s*\d+\.\s*"(.+)"\s*\(([a-z0-9][a-z0-9_-]*)\)\s*$/gim)].map((m) => ({ name: m[1].trim(), slug: m[2] }));
  return picks.length ? picks : null;
}
