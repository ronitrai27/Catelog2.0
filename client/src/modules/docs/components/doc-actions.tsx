"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, ExternalLink, Sparkles } from "lucide-react";
import { buildTsPrompt } from "@/modules/space/components/agent-prompt-dialog";

function useCopied() {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return { copied, copy };
}

/** Copy the page as markdown, or open it in an AI assistant. */
export function CopyPageButton({ markdown, url }: { markdown: string; url: string }) {
  const { copied, copy } = useCopied();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const ask = encodeURIComponent(`Read ${url} and help me with Catelog.`);
  const item = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] text-neutral-700 hover:bg-neutral-100";
  return (
    <div ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={() => copy(markdown)}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-l-lg border border-neutral-200 bg-white px-3 text-[13px] font-medium text-neutral-800 transition-colors hover:bg-neutral-50"
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? "Copied" : "Copy page"}
      </button>
      <button
        type="button"
        aria-label="More page actions"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 cursor-pointer items-center rounded-r-lg border border-l-0 border-neutral-200 bg-white px-2 text-neutral-600 hover:bg-neutral-50"
      >
        <ChevronDown className="size-3.5" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-1.5 w-60 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl">
          <button type="button" className={item} onClick={() => { copy(markdown); setOpen(false); }}>
            <Copy className="size-4" />
            <span><span className="block font-medium text-neutral-900">Copy page</span><span className="text-xs text-neutral-500">As Markdown, for LLMs</span></span>
          </button>
          <a className={item} href={`https://chatgpt.com/?q=${ask}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" />
            <span><span className="block font-medium text-neutral-900">Open in ChatGPT</span><span className="text-xs text-neutral-500">Ask questions about this page</span></span>
          </a>
          <a className={item} href={`https://claude.ai/new?q=${ask}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" />
            <span><span className="block font-medium text-neutral-900">Open in Claude</span><span className="text-xs text-neutral-500">Ask questions about this page</span></span>
          </a>
        </div>
      )}
    </div>
  );
}

/** Copies the setup prompt for coding assistants (Claude Code, Cursor, Codex). */
export function AgentPromptButton() {
  const { copied, copy } = useCopied();
  return (
    <button
      type="button"
      onClick={() => copy(buildTsPrompt("npm"))}
      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-neutral-900 px-3 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700"
    >
      {copied ? <Check className="size-3.5" /> : <Sparkles className="size-3.5" />}
      {copied ? "Prompt copied" : "Copy agent prompt"}
    </button>
  );
}

/** A dark code block with its language and a copy button. */
export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const { copied, copy } = useCopied();
  return (
    <div className="not-prose group my-6 overflow-hidden rounded-xl border border-neutral-800 bg-[#0d1117]">
      <div className="flex items-center justify-between border-b border-neutral-800 bg-[#161b22] px-4 py-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-400">{lang || "text"}</span>
        <button type="button" onClick={() => copy(code)} aria-label="Copy code" className="cursor-pointer rounded-md p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6 text-neutral-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}
