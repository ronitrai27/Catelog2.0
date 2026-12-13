import Link from "next/link";
import Image from "next/image";
import { DocsSidebar } from "@/modules/docs/components/docs-nav";
import { ComingSoon } from "@/modules/web/components/ComingSoon";

export default function DocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      id="docs-scroll"
      className="h-full w-full overflow-y-auto bg-white text-neutral-900 scroll-smooth"
    >
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[88rem] items-center justify-between px-5 md:px-8">
          <div className="flex items-center gap-4">
            <Link href="/" aria-label="Catelog home">
              <Image
                src="/logo.svg"
                alt="Catelog"
                width={100}
                height={30}
                className="h-7 w-auto object-contain"
              />
            </Link>
            <span className="h-5 w-px bg-neutral-200" />
            <Link href="/docs" className="text-sm font-medium">
              Docs
            </Link>
          </div>
          <nav className="flex items-center gap-5 text-sm font-medium text-neutral-900">
            <Link href="/space/marketplace" className="hidden hover:opacity-60 sm:block">Marketplace</Link>
            <Link href="/contact" className="hidden hover:opacity-60 sm:block">Contact</Link>
            <a href="https://github.com/ronitrai27/Catelog2.0" target="_blank" rel="noopener noreferrer" aria-label="Catelog on GitHub" className="hover:opacity-60">
              <svg viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" /></svg>
            </a>
            <ComingSoon className="py-1.5 text-[13px]" />
          </nav>
        </div>
      </header>

      <div className="mx-auto flex max-w-[88rem] gap-10 px-5 md:px-8">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-60 shrink-0 overflow-y-auto py-8 pr-2 lg:block">
          <DocsSidebar />
        </aside>
        <div className="min-w-0 flex-1">
          {/* small screens: the page list as a menu above the article */}
          <details className="mt-6 rounded-xl border border-neutral-200 lg:hidden">
            <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium">Browse the docs</summary>
            <div className="border-t border-neutral-200 p-3"><DocsSidebar /></div>
          </details>
          <div className="flex gap-10">{children}</div>
        </div>
      </div>
    </div>
  );
}
