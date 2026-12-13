"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { authClient } from "@/lib/auth-client";
import { ISO_CSS } from "./iso-light";
import { AutomationsArt, HostedArt, SelfHostedArt, SkillsArt } from "./NavArt";
import { ComingSoon } from "@/modules/web/components/ComingSoon";

const REPO_URL = "https://github.com/ronitrai27/Catelog2.0";

const CATEGORIES = [
  { label: "Skills", text: "SKILL.md packages for your own agent", href: "/space/marketplace?kind=skill", Art: SkillsArt },
  { label: "Self-hosted agents", text: "Open source, you install and run them", href: "/space/marketplace?kind=hosted", Art: SelfHostedArt },
  { label: "Hosted agents", text: "Run them here and pay with credits", href: "/space/marketplace?kind=agents", Art: HostedArt },
  { label: "Automations", text: "Workflows built in tools like n8n", href: "/space/marketplace?kind=automation", Art: AutomationsArt },
];

const LINK = "text-black transition-opacity hover:opacity-60";

function GithubMark() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden>
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

const GithubLink = () => (
  <a href={REPO_URL} target="_blank" rel="noopener noreferrer" aria-label="Catelog on GitHub (open source)" title="Open source on GitHub" className={LINK}>
    <GithubMark />
  </a>
);

/** The landing and contact pages' top bar. */
export default function SiteNav() {
  const { data: session } = authClient.useSession();
  const user = session?.user;
  // the server renders the signed-out bar; show the session only after mounting, so the two match
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [active, setActive] = useState(0);
  const { Art } = CATEGORIES[active];

  return (
    <header className="relative z-30 flex shrink-0 items-center justify-between px-6 py-5 md:px-12 lg:px-20">
      <style>{ISO_CSS}</style>
      <Link href="/" aria-label="Catelog home">
        <Image src="/logo.svg" alt="Catelog" width={120} height={36} className="h-10 w-auto object-contain" priority />
      </Link>

      <nav className="hidden items-center gap-8 text-sm font-medium text-black md:flex">
        <Link href="/" className={LINK}>Home</Link>

        {/* hover or keyboard focus opens it; leaving or Escape closes it */}
        <div
          className="relative"
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        >
          <button type="button" aria-expanded={open} onClick={() => setOpen(true)} onFocus={() => setOpen(true)} className={`flex cursor-pointer items-center gap-1 ${LINK}`}>
            Marketplace <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            // pt-3 keeps the pointer inside while it travels from the button to the panel
            <div className="absolute left-1/2 top-full w-[520px] -translate-x-1/2 pt-3">
              <div className="grid grid-cols-[200px_1fr] gap-2 rounded-xl border border-neutral-200 bg-white p-2 shadow-xl animate-in fade-in-0 zoom-in-95">
                <div className="overflow-hidden rounded-lg border border-neutral-200">
                  <Art />
                </div>
                <ul className="flex flex-col justify-center">
                  {CATEGORIES.map((c, i) => (
                    <li key={c.label}>
                      <Link
                        href={c.href}
                        onMouseEnter={() => setActive(i)}
                        onFocus={() => setActive(i)}
                        className={`block rounded-lg px-3 py-2 ${active === i ? "bg-neutral-100" : ""}`}
                      >
                        <span className="block text-sm font-medium text-neutral-900">{c.label}</span>
                        <span className="block text-xs font-normal text-neutral-500">{c.text}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>

        <Link href="/docs" className={LINK}>Docs</Link>
        <Link href="/contact" className={LINK}>Contact</Link>
        <GithubLink />
      </nav>

      <div className="flex items-center gap-3 text-black">
        <Link href="/docs/publishing" className="hidden sm:block">
          <Button variant="outline" className="rounded-full border-neutral-300 bg-white px-5 text-sm font-medium text-black hover:bg-neutral-100 dark:border-neutral-300 dark:bg-white dark:text-black dark:hover:bg-neutral-100">Register Agent</Button>
        </Link>
        {mounted && session ? (
          <>
            <Avatar className="size-9 border border-white shadow-xs">
              {user?.image ? <AvatarImage src={user.image} alt={user.name || "User avatar"} /> : null}
              <AvatarFallback className="bg-linear-to-tr from-violet-500 via-indigo-500 to-cyan-400 text-xs font-semibold uppercase text-white">
                {user?.name ? user.name.slice(0, 2) : "U"}
              </AvatarFallback>
            </Avatar>
            <Link href="/space">
              <Button className="rounded-full bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-800">
                Continue <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </>
        ) : (
          <>
            <ComingSoon />
          </>
        )}
        <button type="button" aria-label="Menu" aria-expanded={mobile} onClick={() => setMobile((v) => !v)} className="cursor-pointer md:hidden">
          {mobile ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {mobile && (
        <nav className="absolute inset-x-4 top-full flex flex-col gap-1 rounded-xl border border-neutral-200 bg-white p-3 text-sm font-medium text-black shadow-xl md:hidden">
          <Link href="/" className="rounded-md px-3 py-2">Home</Link>
          {CATEGORIES.map((c) => (
            <Link key={c.label} href={c.href} className="rounded-md px-3 py-2">{c.label}</Link>
          ))}
          <Link href="/docs" className="rounded-md px-3 py-2">Docs</Link>
          <Link href="/contact" className="rounded-md px-3 py-2">Contact</Link>
          <span className="px-3 py-2"><GithubLink /></span>
        </nav>
      )}
    </header>
  );
}
