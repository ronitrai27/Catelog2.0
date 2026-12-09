/**
 * A short, cleaned excerpt of a self-hosted agent's README, for get_agent_details. Public GitHub only (raw file,
 * no API quota), cut hard so a long README never floods the model, cached for a few minutes, and never throws:
 * `null` means "could not read it".
 */
const CACHE_MS = 10 * 60_000;
const MISS_MS = 60_000;
const cache = new Map<string, { at: number; text: string | null }>();

/** "https://github.com/owner/name" (also .git, trailing slash) -> "owner/name"; anything else is null. */
export function githubRepoOf(url: string | null | undefined): string | null {
  const m = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]{1,100})\/([\w.-]{1,100}?)(?:\.git)?\/?(?:[#?].*)?$/i.exec((url ?? "").trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

async function raw(repo: string, file: string): Promise<string> {
  const res = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${file}`, { signal: AbortSignal.timeout(4_000), cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.text()).slice(0, 60_000);
}

/** Drops what costs tokens and says nothing: comments, images, badges, HTML tags, blank runs. */
function clean(md: string): string {
  return md
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function readmeExcerpt(repo: string, maxChars: number): Promise<string | null> {
  const key = repo.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.text ? CACHE_MS : MISS_MS)) return hit.text ? cut(hit.text, maxChars) : null;
  let text: string | null = null;
  try {
    text = clean(await Promise.any(["README.md", "readme.md", "README.markdown", "README", "README.rst"].map((f) => raw(repo, f))));
  } catch {
    text = null;
  }
  if (text !== null && text.length === 0) text = null;
  cache.set(key, { at: Date.now(), text });
  return text ? cut(text, maxChars) : null;
}

/** Cut at a paragraph (or line) boundary near the limit. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const at = Math.max(head.lastIndexOf("\n\n"), head.lastIndexOf("\n"));
  return `${(at > max * 0.5 ? head.slice(0, at) : head).trimEnd()}\n…[README cut here]`;
}
