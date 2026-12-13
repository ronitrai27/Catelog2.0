import { DOCS, docHref, docMarkdown } from "@/modules/docs/content";
import { SITE_NAME, SITE_URL } from "@/lib/site";

/** Every docs page as one markdown file, for LLMs and answer engines. */
export function GET() {
  const body = [
    `# ${SITE_NAME} documentation`,
    "",
    ...DOCS.flatMap((d) => [
      `<!-- ${SITE_URL}${docHref(d.slug)} -->`,
      docMarkdown(d).replace(/\]\(\//g, `](${SITE_URL}/`),
      ...(d.faq.length ? ["## Frequently asked questions", "", ...d.faq.flatMap((f) => [`### ${f.q}`, "", f.a, ""])] : []),
      "---",
      "",
    ]),
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
