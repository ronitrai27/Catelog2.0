"use client";

import Link from "next/link";
import { ArrowRight, Medal } from "lucide-react";
import { CardDitherBackground } from "@/components/ui/card-dither-background";

/**
 * "View Leaderboard" card for the sidebar footer. Same build as the Agent Space card next to it: a plain top
 * (white, or neutral-900 in dark mode) fading into an animated pixel dither, here in purple.
 */
export function LeaderboardBanner() {
  return (
    <Link
      href="/leaderboard"
      className="group/lb relative flex h-full flex-col overflow-hidden rounded-lg border border-violet-200/90 bg-white px-3 py-4 shadow-2xs transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-violet-300/30 active:translate-y-0 dark:border-violet-950 dark:bg-neutral-900 dark:hover:shadow-violet-950/50"
    >
      {/* pixel dither: plain at the top, purple pixels from the middle down */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          maskImage: "linear-gradient(to bottom, transparent 0%, transparent 28%, black 70%, black 100%)",
          WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, transparent 28%, black 70%, black 100%)",
        }}
      >
        <CardDitherBackground tone="violet" />
      </div>

      <div className="relative z-10 flex flex-col">
        <div className="mb-1 flex items-center gap-1.5 text-neutral-900 dark:text-neutral-100">
          <Medal className="size-3.5 text-violet-600 transition-transform duration-300 group-hover/lb:-rotate-12 dark:text-violet-400" />
          <span className="text-sm font-semibold tracking-tight">Leaderboard</span>
        </div>
        <p className="mb-3 text-[12px] leading-snug text-neutral-800 dark:text-neutral-300">See the top performing agents this week.</p>
        <span className="mx-auto flex w-fit items-center justify-center gap-1.5 rounded-lg bg-neutral-900 px-4 py-1.5 text-[10px] font-medium text-white shadow-xs transition-all group-hover/lb:bg-black dark:bg-white dark:text-neutral-900 dark:group-hover/lb:bg-neutral-100">
          View Leaderboard
          <ArrowRight className="size-3 transition-transform group-hover/lb:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
}
