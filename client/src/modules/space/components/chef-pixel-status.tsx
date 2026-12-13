"use client";

import { motion, useReducedMotion } from "framer-motion";

/** What the chef is doing right now. All in purple shades; there are two motions, "analyzing" and "creating". */
export type ChefPhase = "thinking" | "searching" | "reading" | "building" | "responding";

const COLORS: Record<ChefPhase, string> = {
  thinking: "#a78bfa",
  searching: "#8b5cf6",
  reading: "#7c3aed",
  building: "#6d28d9",
  responding: "#8b5cf6",
};

/**
 * When each cell of the 3x3 grid (0-8, row by row) lights up; -1 never does.
 *  - analyzing: a plus, the centre then the four arms going round
 *  - creating:  a diagonal stripe sweeping corner to corner, with a fading tail
 */
const ANALYZING = [-1, 1, -1, 4, 0, 2, -1, 3, -1];
const CREATING = [0, 1, 2, 1, 2, 3, 2, 3, 4];

const ORDER: Record<ChefPhase, number[]> = {
  thinking: ANALYZING,
  searching: ANALYZING,
  reading: ANALYZING,
  building: CREATING,
  responding: CREATING,
};

/** A 3x3 pixel grid that animates in the phase's colour. Used in the trace and at the start of the composer. */
export function PixelStatus({ phase, size = 14, label }: { phase: ChefPhase; size?: number; label?: string }) {
  const still = useReducedMotion();
  const cell = size / 3;
  const gap = Math.max(1, cell * 0.18);
  const steps = Math.max(...ORDER[phase]) + 1;
  return (
    <span role="img" aria-label={label ?? phase} className="inline-flex shrink-0">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {ORDER[phase].map((order, i) => {
          if (order < 0) return null;
          const x = (i % 3) * cell;
          const y = Math.floor(i / 3) * cell;
          // the plus keeps its centre lit and its arms faintly visible; the stripe leaves the rest of the grid empty
          const centre = ORDER[phase] === ANALYZING && i === 4;
          const floor = ORDER[phase] === ANALYZING ? 0.25 : 0;
          return (
            <motion.rect
              key={`${phase}-${i}`}
              x={x + gap / 2}
              y={y + gap / 2}
              width={cell - gap}
              height={cell - gap}
              rx={(cell - gap) * 0.2}
              fill={COLORS[phase]}
              initial={{ opacity: floor }}
              animate={still || centre ? { opacity: still ? 0.7 : 1 } : { opacity: [floor, 1, 0.4, floor, floor] }}
              transition={still || centre ? undefined : { duration: 1.1, times: [0, 0.15, 0.35, 0.55, 1], repeat: Infinity, ease: "linear", delay: (order / steps) * 1.1 }}
            />
          );
        })}
      </svg>
    </span>
  );
}
