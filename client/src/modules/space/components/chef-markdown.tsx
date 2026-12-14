"use client";

import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Renders the chef's reply: bold, lists, tables, code and links, styled to match the chat. Raw HTML is not allowed. */
export const ChefMarkdown = memo(function ChefMarkdown({ children, compact = false }: { children: string; compact?: boolean }) {
  return (
    <div
      className={
        compact
          ? "flex flex-col gap-2 text-[13px] leading-6 text-muted-foreground"
          : "flex flex-col gap-3 text-[15px] leading-relaxed text-foreground"
      }
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p>{children}</p>,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
              {children}
            </a>
          ),
          // never load an image the model wrote: its URL could carry chat data to another server
          img: ({ alt }) => (alt ? <span>{alt}</span> : null),
          ul: ({ children }) => <ul className="ml-5 list-disc space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="ml-5 list-decimal space-y-1">{children}</ol>,
          h1: ({ children }) => <h3 className="text-lg font-semibold">{children}</h3>,
          h2: ({ children }) => <h3 className="text-base font-semibold">{children}</h3>,
          h3: ({ children }) => <h4 className="text-[15px] font-semibold">{children}</h4>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>
          ),
          hr: () => <hr className="border-border" />,
          code: ({ className, children }) =>
            className ? (
              <code className={`${className} font-mono text-[13px]`}>{children}</code>
            ) : (
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px]">{children}</code>
            ),
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-3">{children}</pre>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-left text-sm">{children}</table>
            </div>
          ),
          // light purple header; the first column (the facts) is divided from the agent columns by a vertical line
          thead: ({ children }) => <thead className="bg-violet-100/70 dark:bg-violet-500/15">{children}</thead>,
          // body rows alternate: 1st plain, 2nd light purple, 3rd plain...
          tbody: ({ children }) => (
            <tbody className="[&>tr:nth-child(even)]:bg-violet-50 dark:[&>tr:nth-child(even)]:bg-violet-500/10">{children}</tbody>
          ),
          th: ({ children }) => (
            <th className="border-b border-violet-200/80 px-3 py-2 font-medium text-violet-950 first:border-r first:border-r-violet-200/80 dark:border-violet-400/25 dark:text-violet-100 dark:first:border-r-violet-400/25">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-border px-3 py-2 first:border-r first:border-r-violet-200/80 last:border-b-0 dark:first:border-r-violet-400/25">
              {children}
            </td>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
