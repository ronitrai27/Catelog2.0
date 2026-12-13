import Link from "next/link";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { headingId } from "../content";
import { CodeBlock } from "./doc-actions";

const text = (n: ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(text).join("") : n && typeof n === "object" && "props" in n ? text((n as { props: { children?: ReactNode } }).props.children) : "";

/** Docs markdown with the site's own typography. Internal links stay in the app. */
export function DocMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h2: ({ children }) => (
          <h2 id={headingId(text(children))} className="group mt-14 scroll-mt-24 border-t border-neutral-100 pt-10 text-[1.6rem] font-semibold tracking-tight text-neutral-950 first:mt-8 first:border-0 first:pt-0">
            <a href={`#${headingId(text(children))}`}>{children}</a>
          </h2>
        ),
        h3: ({ children }) => <h3 className="mt-8 text-lg font-semibold tracking-tight text-neutral-950">{children}</h3>,
        p: ({ children }) => <p className="mt-4 text-[15.5px] leading-7 text-neutral-600">{children}</p>,
        ul: ({ children }) => <ul className="mt-4 space-y-2 pl-5 text-[15.5px] leading-7 text-neutral-600 marker:text-neutral-400 [list-style:disc]">{children}</ul>,
        ol: ({ children }) => <ol className="mt-4 space-y-2.5 pl-5 text-[15.5px] leading-7 text-neutral-600 marker:font-medium marker:text-neutral-900 [list-style:decimal]">{children}</ol>,
        li: ({ children }) => <li className="pl-1.5">{children}</li>,
        strong: ({ children }) => <strong className="font-semibold text-neutral-900">{children}</strong>,
        a: ({ href = "", children }) =>
          href.startsWith("/") || href.startsWith("#") ? (
            <Link href={href} className="font-medium text-neutral-900 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-900">{children}</Link>
          ) : (
            <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-neutral-900 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-900">{children}</a>
          ),
        blockquote: ({ children }) => <blockquote className="mt-6 rounded-xl border border-neutral-200 bg-neutral-50 px-5 py-1 [&_p]:text-neutral-700">{children}</blockquote>,
        table: ({ children }) => (
          <div className="mt-6 overflow-x-auto rounded-xl border border-neutral-200">
            <table className="w-full border-collapse text-left text-[14px]">{children}</table>
          </div>
        ),
        thead: ({ children }) => <thead className="bg-neutral-50 text-[13px] text-neutral-900">{children}</thead>,
        th: ({ children }) => <th className="border-b border-neutral-200 px-4 py-2.5 font-semibold">{children}</th>,
        td: ({ children }) => <td className="border-b border-neutral-100 px-4 py-2.5 align-top text-neutral-600 [tr:last-child_&]:border-0">{children}</td>,
        pre: ({ children }) => {
          const el = children as { props?: { className?: string; children?: ReactNode } };
          const lang = /language-(\w+)/.exec(el?.props?.className ?? "")?.[1];
          return <CodeBlock code={text(el?.props?.children).replace(/\n$/, "")} lang={lang} />;
        },
        code: ({ children }) => <code className="rounded-md border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 font-mono text-[0.85em] text-neutral-900">{children}</code>,
        hr: () => <hr className="my-10 border-neutral-200" />,
      }}
    >
      {children}
    </ReactMarkdown>
  );
}
