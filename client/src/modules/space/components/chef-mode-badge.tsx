"use client";

import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import type { Mode } from "@/chef/mode";

/**
 * An isometric cooking pot built from cubes: a purple cube pot with two small amber "ingredient" cubes that bob above
 * it (the steps of a pipeline). Every face is a flat rhombus, so it reads as isometric. Colours are fixed on purpose:
 * the same in light and dark themes.
 */
const mini = (cx: number, cy: number) => ({
  top: `${cx},${cy - 3} ${cx + 3},${cy - 1.5} ${cx},${cy} ${cx - 3},${cy - 1.5}`,
  left: `${cx - 3},${cy - 1.5} ${cx},${cy} ${cx},${cy + 3.4} ${cx - 3},${cy + 1.9}`,
  right: `${cx},${cy} ${cx + 3},${cy - 1.5} ${cx + 3},${cy + 1.9} ${cx},${cy + 3.4}`,
});

function MiniCube({ cx, cy, delay }: { cx: number; cy: number; delay: number }) {
  const still = useReducedMotion();
  const f = mini(cx, cy);
  return (
    <motion.g animate={still ? undefined : { y: [0, -1.6, 0] }} transition={{ duration: 2.4, delay, repeat: Infinity, ease: "easeInOut" }}>
      <polygon points={f.left} fill="#f59e0b" />
      <polygon points={f.right} fill="#d97706" />
      <polygon points={f.top} fill="#fcd34d" />
    </motion.g>
  );
}

export function IsoPot({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      {/* the pot: left face, right face, top face, then the opening with the broth */}
      <polygon points="6,16.5 16,22 16,31 6,25.5" fill="#a78bfa" />
      <polygon points="16,22 26,16.5 26,25.5 16,31" fill="#7c3aed" />
      <polygon points="16,11 26,16.5 16,22 6,16.5" fill="#ddd6fe" />
      <polygon points="16,13.2 23,17 16,20.8 9,17" fill="#4c1d95" />
      <polygon points="16,14.4 20.6,17 16,19.6 11.4,17" fill="#c4b5fd" />
      <MiniCube cx={11} cy={8} delay={0} />
      <MiniCube cx={21} cy={6} delay={0.8} />
    </svg>
  );
}

/**
 * Shown in the agent trace when Chef changes mode on a message. Entering pipeline mode is the "Cooking mode activated"
 * badge; leaving it is a quiet one-liner. Only sent on a change, so it appears once per switch.
 */
export function ModeBadge({ mode }: { mode: Mode }) {
  if (mode === "pipeline") {
    return (
      // the badge, then a purple line to the end of the column: everything below it happened in cooking mode
      <div role="status" className="flex w-full min-w-0 items-center gap-2">
        <motion.div
          initial={{ opacity: 0, y: 4, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 380, damping: 26 }}
          className="inline-flex w-fit shrink-0 items-center gap-2 rounded-full border border-purple-200 bg-linear-to-r from-white to-purple-200 py-0.5 pr-4 pl-2 text-[11px] font-medium text-black shadow-sm dark:border-purple-400/25 dark:from-white/5 dark:to-purple-500/30 dark:text-white"
        >
          <IsoPot />
          Cooking mode activated
        </motion.div>
        <motion.span
          aria-hidden="true"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.5, delay: 0.15, ease: "easeOut" }}
          className="h-px flex-1 origin-left bg-linear-to-r from-purple-400 to-purple-200 dark:from-purple-400/60 dark:to-purple-400/20"
        />
      </div>
    );
  }
  return (
    <motion.div
      role="status"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="inline-flex w-fit items-center gap-1.5 rounded-full border bg-muted/50 px-2.5 py-1 text-[12px] text-muted-foreground"
    >
      <ArrowLeft className="size-3" />
      Back to normal chat
    </motion.div>
  );
}
