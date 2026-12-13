import type { Metadata } from "next";
import { Suspense } from "react";
import { ArrowUpRight } from "lucide-react";
import ContactForm from "@/modules/web/components/ContactForm";
import Footer from "@/modules/web/components/Footer";
import SiteNav from "@/modules/web/components/SiteNav";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact Rox, the founder building Catelog, the marketplace for AI agents.",
  alternates: { canonical: "/contact" },
};

const SOCIALS = [
  {
    name: "LinkedIn",
    handle: "in/rox-aa53a1300",
    href: "https://www.linkedin.com/in/rox-aa53a1300/",
    icon: "M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13Zm1.78 13.02H3.55V9h3.57v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z",
  },
  {
    name: "GitHub",
    handle: "ronitrai27",
    href: "https://github.com/ronitrai27",
    icon: "M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z",
  },
  {
    name: "Instagram",
    handle: "@buildwithrox",
    href: "https://www.instagram.com/buildwithrox/",
    icon: "M12 2.16c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23-.06-1.27-.07-1.65-.07-4.85s.01-3.58.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41 1.27-.06 1.65-.07 4.85-.07M12 0C8.74 0 8.33.01 7.05.07 5.78.13 4.9.33 4.14.63a5.9 5.9 0 0 0-2.13 1.38A5.9 5.9 0 0 0 .63 4.14C.33 4.9.13 5.78.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.06 1.27.26 2.15.56 2.91.31.79.72 1.46 1.38 2.13.67.66 1.34 1.07 2.13 1.38.76.3 1.64.5 2.91.56C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c1.27-.06 2.15-.26 2.91-.56a5.9 5.9 0 0 0 2.13-1.38 5.9 5.9 0 0 0 1.38-2.13c.3-.76.5-1.64.56-2.91.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.06-1.27-.26-2.15-.56-2.91a5.9 5.9 0 0 0-1.38-2.13A5.9 5.9 0 0 0 19.86.63c-.76-.3-1.64-.5-2.91-.56C15.67.01 15.26 0 12 0Zm0 5.84a6.16 6.16 0 1 0 0 12.32 6.16 6.16 0 0 0 0-12.32ZM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm6.41-11.85a1.44 1.44 0 1 0 0 2.88 1.44 1.44 0 0 0 0-2.88Z",
  },
];

export default function ContactPage() {
  return (
    <div className="h-screen w-full overflow-y-auto bg-white text-neutral-900">
      <Suspense fallback={<div className="h-20" />}>
        <SiteNav />
      </Suspense>
      <main className="mx-auto max-w-5xl px-4 pb-20 md:px-8">
        {/* a calm lake: same family of nature photos as the landing page */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=2000&q=80"
          alt="A quiet lake between mountains"
          draggable={false}
          className="h-64 w-full rounded-2xl object-cover md:h-80"
        />

        <div className="mt-14 grid items-start gap-12 md:grid-cols-[1fr_1.1fr]">
          <div>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight md:text-5xl">Contact Rox</h1>
            <p className="mt-4 max-w-sm text-base leading-relaxed text-neutral-600">
              I&apos;m Rox, the founder building Catelog. Tell me what you are working on, what broke, or what you wish it did.
              Your message comes to me.
            </p>

            <ul className="mt-8 max-w-sm divide-y divide-neutral-200 border-y border-neutral-200">
              {SOCIALS.map((s) => (
                <li key={s.name}>
                  <a href={s.href} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-3.5 py-3.5">
                    <span className="flex size-9 items-center justify-center rounded-lg border border-neutral-200 transition-colors group-hover:border-neutral-900 group-hover:bg-neutral-900 group-hover:text-white">
                      <svg viewBox="0 0 24 24" fill="currentColor" className="size-4" aria-hidden>
                        <path d={s.icon} />
                      </svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{s.name}</span>
                      <span className="block truncate text-xs text-neutral-500">{s.handle}</span>
                    </span>
                    <ArrowUpRight className="size-4 text-neutral-400 transition-colors group-hover:text-neutral-900" />
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)] md:p-8">
            <ContactForm />
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
