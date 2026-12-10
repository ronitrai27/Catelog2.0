"use client";

import { motion, useReducedMotion } from "framer-motion";

/** What the chef is doing right now. Each has its own pixel pattern, all in purple shades. */
export type ChefPhase = "thinking" | "searching" | "reading" | "building" | "responding";

const COLORS: Record<ChefPhase, { on: string; glow: string }> = {
  thinking: { on: "#a78bfa", glow: "rgba(167,139,250,0.5)" },
  searching: { on: "#8b5cf6", glow: "rgba(139,92,246,0.45)" },
  reading: { on: "#7c3aed", glow: "rgba(124,58,237,0.45)" },
  building: { on: "#6d28d9", glow: "rgba(109,40,217,0.5)" },
  responding: { on: "#8b5cf6", glow: "rgba(139,92,246,0.45)" },
};

// when each 3x3 cell (0-8, row by row) lights up: a different motion per phase
const ORDER: Record<ChefPhase, number[]> = {
  thinking: [0, 1, 2, 1, 2, 3, 2, 3, 4], // diagonal sweep
  searching: [0, 1, 2, 7, 8, 3, 6, 5, 4], // a ring going round (centre lit last)
  reading: [0, 0, 0, 1, 1, 1, 2, 2, 2], // rows, top to bottom
  building: [2, 2, 2, 1, 1, 1, 0, 0, 0], // stacks up from the bottom row
  responding: [0, 1, 2, 0, 1, 2, 0, 1, 2], // columns, left to right (like typing)
};

/** A 3x3 pixel grid that animates in the phase's colour. Used in the trace header and at the start of the composer. */
export function PixelStatus({ phase, size = 14, label }: { phase: ChefPhase; size?: number; label?: string }) {
  const still = useReducedMotion();
  const c = COLORS[phase];
  const cell = size / 3;
  const gap = Math.max(1, cell * 0.18);
  const steps = Math.max(...ORDER[phase]) + 1;
  return (
    <span role="img" aria-label={label ?? phase} className="inline-flex shrink-0" style={{ filter: `drop-shadow(0 0 3px ${c.glow})` }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => {
          const x = (i % 3) * cell;
          const y = Math.floor(i / 3) * cell;
          return (
            <motion.rect
              key={`${phase}-${i}`}
              x={x + gap / 2}
              y={y + gap / 2}
              width={cell - gap}
              height={cell - gap}
              rx={(cell - gap) * 0.2}
              fill={c.on}
              initial={{ opacity: 0.18 }}
              animate={still ? { opacity: 0.7 } : { opacity: [0.18, 1, 0.18] }}
              transition={still ? undefined : { duration: 1.1, repeat: Infinity, ease: "easeInOut", delay: (ORDER[phase][i] / steps) * 0.9 }}
            />
          );
        })}
      </svg>
    </span>
  );
}
