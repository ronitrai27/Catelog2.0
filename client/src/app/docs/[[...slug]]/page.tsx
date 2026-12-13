import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import { DOCS, docBySlug, docHref, docMarkdown, docToc } from "@/modules/docs/content";
import { OnThisPage } from "@/modules/docs/components/docs-nav";
import { DocMarkdown } from "@/modules/docs/components/doc-markdown";
import { AgentPromptButton, CopyPageButton } from "@/modules/docs/components/doc-actions";
import { SITE_NAME, SITE_URL, jsonLd } from "@/lib/site";

type Props = { params: Promise<{ slug?: string[] }> };

export function generateStaticParams() {
  return DOCS.map((d) => ({ slug: d.slug ? [d.slug] : [] }));
}

const pageOf = async (params: Props["params"]) => {
  const { slug = [] } = await params;
  return slug.length <= 1 ? docBySlug(slug[0] ?? "") : undefined;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await pageOf(params);
  if (!d) return {};
  const url = docHref(d.slug);
  return {
    title: d.slug ? `${d.title} · Docs` : "Docs: What is Catelog?",
    description: d.description,
    alternates: { canonical: url },
    openGraph: { type: "article", url, title: `${d.title} | ${SITE_NAME} Docs`, description: d.description },
    twitter: { card: "summary_large_image", title: `${d.title} | ${SITE_NAME} Docs`, description: d.description },
  };
}

// the pages are prerendered from generateStaticParams; Suspense keeps navigation between them instant
export default function DocPage({ params }: Props) {
  return (
    <Suspense fallback={<main className="min-w-0 flex-1 py-14" />}>
      <DocBody params={params} />
    </Suspense>
  );
}

async function DocBody({ params }: Props) {
  const d = await pageOf(params);
  if (!d) notFound();
  const i = DOCS.indexOf(d);
  const prev = DOCS[i - 1];
  const next = DOCS[i + 1];
  const url = `${SITE_URL}${docHref(d.slug)}`;
  const toc = [...docToc(d.markdown), ...(d.faq.length ? [{ id: "faq", title: "FAQ" }] : [])];
  const markdown = docMarkdown(d) + (d.faq.length ? `\n## Frequently asked questions\n\n${d.faq.map((f) => `### ${f.q}\n\n${f.a}`).join("\n\n")}\n` : "");

  // structured data: the article, where it sits, and its questions (answer engines read these)
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        headline: d.title,
        description: d.description,
        url,
        inLanguage: "en",
        author: { "@type": "Person", name: "Rox (Ronit Rai)", url: "https://github.com/ronitrai27" },
        publisher: { "@id": `${SITE_URL}/#organization` },
        isPartOf: { "@type": "WebSite", "@id": `${SITE_URL}/#website` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Docs", item: `${SITE_URL}/docs` },
          ...(d.slug ? [{ "@type": "ListItem", position: 2, name: d.title, item: url }] : []),
        ],
      },
      ...(d.faq.length
        ? [{ "@type": "FAQPage", mainEntity: d.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }]
        : []),
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />
      <main className="min-w-0 flex-1 py-10 lg:py-14">
        <article className="mx-auto max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm text-neutral-500">
              <Link href="/docs" className="hover:text-neutral-900">Docs</Link>
              <ChevronRight className="size-3.5" />
              <span>{d.group}</span>
              <ChevronRight className="size-3.5" />
              <span className="text-neutral-900">{d.title}</span>
            </nav>
            <div className="flex items-center gap-2">
              {d.prompt && <AgentPromptButton />}
              <CopyPageButton markdown={markdown} url={url} />
            </div>
          </div>

          <h1 className="mt-8 text-4xl font-semibold tracking-tight text-neutral-950 md:text-[2.75rem] md:leading-[1.1]">{d.title}</h1>
          <p className="mt-4 text-lg leading-8 text-neutral-500">{d.description}</p>

          <div className="mt-10">
            <DocMarkdown>{d.markdown}</DocMarkdown>
          </div>

          {d.faq.length > 0 && (
            <section>
              <h2 id="faq" className="mt-14 scroll-mt-24 border-t border-neutral-100 pt-10 text-[1.6rem] font-semibold tracking-tight text-neutral-950">
                Frequently asked questions
              </h2>
              <div className="mt-6 divide-y divide-neutral-200 rounded-xl border border-neutral-200">
                {d.faq.map((f) => (
                  <details key={f.q} className="group px-5 py-4">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium text-neutral-900">
                      {f.q}
                      <ChevronRight className="size-4 shrink-0 text-neutral-400 transition-transform group-open:rotate-90" />
                    </summary>
                    <p className="mt-3 text-[15px] leading-7 text-neutral-600">{f.a}</p>
                  </details>
                ))}
              </div>
            </section>
          )}

          <nav aria-label="Pagination" className="mt-16 grid gap-3 border-t border-neutral-200 pt-8 sm:grid-cols-2">
            {prev ? (
              <Link href={docHref(prev.slug)} className="group rounded-xl border border-neutral-200 p-4 transition-colors hover:border-neutral-900">
                <span className="flex items-center gap-1 text-xs text-neutral-500"><ArrowLeft className="size-3" /> Previous</span>
                <span className="mt-1 block font-medium text-neutral-900">{prev.title}</span>
              </Link>
            ) : <span />}
            {next && (
              <Link href={docHref(next.slug)} className="group rounded-xl border border-neutral-200 p-4 text-right transition-colors hover:border-neutral-900">
                <span className="flex items-center justify-end gap-1 text-xs text-neutral-500">Next <ArrowRight className="size-3" /></span>
                <span className="mt-1 block font-medium text-neutral-900">{next.title}</span>
              </Link>
            )}
          </nav>
        </article>
      </main>
      <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-56 shrink-0 py-14 xl:block">
        <OnThisPage items={toc} />
      </aside>
    </>
  );
}
