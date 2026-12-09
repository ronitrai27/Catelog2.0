import React from "react";

/**
 * Isometric abstract icons for the section headings of agent, self-hosted and skill pages.
 * Each icon is a few flat-shaded prisms (top, left and right faces); the viewBox is fitted to the drawing.
 */

type Tone = readonly [top: string, left: string, right: string];
const TONES = {
  emerald: ["#6ee7b7", "#10b981", "#047857"],
  amber: ["#fcd34d", "#f59e0b", "#b45309"],
  sky: ["#7dd3fc", "#0ea5e9", "#0369a1"],
  rose: ["#fda4af", "#f43f5e", "#be123c"],
  indigo: ["#a5b4fc", "#6366f1", "#4338ca"],
  violet: ["#c4b5fd", "#8b5cf6", "#6d28d9"],
  slate: ["#e2e8f0", "#94a3b8", "#64748b"],
  ink: ["#64748b", "#334155", "#1e293b"],
} as const satisfies Record<string, Tone>;
type ToneName = keyof typeof TONES;

/** x, y, z (grid position), w, d, h (size), tone. */
type Prism = readonly [number, number, number, number, number, number, ToneName];

const S = 4.4; // pixels per grid unit
const COS = 0.866;

/** Screen position of a grid point (before the viewBox is fitted). */
const proj = (x: number, y: number, z: number): [number, number] => [(x - y) * COS * S, (x + y) * 0.5 * S - z * S];

function Iso({ prisms, className }: { prisms: Prism[]; className?: string }) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const pts = (list: [number, number, number][]) =>
    list
      .map(([x, y, z]) => {
        const [sx, sy] = proj(x, y, z);
        minX = Math.min(minX, sx);
        maxX = Math.max(maxX, sx);
        minY = Math.min(minY, sy);
        maxY = Math.max(maxY, sy);
        return `${sx.toFixed(2)},${sy.toFixed(2)}`;
      })
      .join(" ");
  const faces = prisms.map(([x, y, z, w, d, h, tone], i) => {
    const [top, left, right] = TONES[tone];
    const t = z + h;
    return (
      <g key={i} strokeLinejoin="round" strokeWidth={0.35} stroke="rgb(0 0 0 / 0.18)">
        {/* left face (the +y side), right face (the +x side), then the top */}
        <polygon fill={left} points={pts([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, t], [x, y + d, t]])} />
        <polygon fill={right} points={pts([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, t], [x + w, y, t]])} />
        <polygon fill={top} points={pts([[x, y, t], [x + w, y, t], [x + w, y + d, t], [x, y + d, t]])} />
      </g>
    );
  });
  // a square viewBox around the drawing, so every icon is centred and fills the same box
  const side = Math.max(maxX - minX, maxY - minY) + 2;
  const vb = `${((minX + maxX) / 2 - side / 2).toFixed(2)} ${((minY + maxY) / 2 - side / 2).toFixed(2)} ${side.toFixed(2)} ${side.toFixed(2)}`;
  return (
    <svg viewBox={vb} className={className} aria-hidden="true" fill="none">
      {faces}
    </svg>
  );
}

type IconProps = { className?: string };
const make = (prisms: Prism[]) =>
  function IsoIcon({ className }: IconProps) {
    return <Iso prisms={prisms} className={className} />;
  };

/** Key capabilities: rising steps with a spark on top. */
export const IsoCapabilities = make(
  [
    [0, 0, 0, 1, 3, 1, "emerald"],
    [1, 0, 0, 1, 3, 2, "emerald"],
    [2, 0, 0, 1, 3, 3, "emerald"],
    [2.1, 1.1, 3.4, 0.8, 0.8, 0.8, "amber"],
  ],
);

/** README / SKILL.md: pages stacked and shrinking. */
export const IsoReadme = make(
  [
    [0, 0, 0, 3, 3, 0.55, "slate"],
    [0.2, 0.2, 0.55, 2.6, 2.6, 0.55, "sky"],
    [0.4, 0.4, 1.1, 2.2, 2.2, 0.55, "slate"],
    [0.6, 0.6, 1.65, 1.8, 1.8, 0.55, "sky"],
  ],
);

export const IsoSkillMd = make(
  [
    [0, 0, 0, 3, 3, 0.55, "slate"],
    [0, 0, 0.55, 3, 3, 0.55, "violet"],
    [0.4, 0.4, 1.1, 2.2, 2.2, 0.55, "slate"],
    [0.8, 0.8, 1.65, 1.4, 1.4, 0.55, "violet"],
  ],
);

/** Setup instructions: a terminal slab with a prompt block and a cursor bar. */
export const IsoSetup = make(
  [
    [0, 0, 0, 3, 3, 0.6, "slate"],
    [0, 0, 0.6, 3, 0.5, 2, "ink"],
    [0.6, 1.1, 0.6, 0.6, 0.6, 0.6, "amber"],
    [1.6, 1.3, 0.6, 1.1, 0.3, 0.3, "amber"],
  ],
);

/** How to use: steps going down. */
export const IsoHowTo = make(
  [
    [0, 0, 0, 3, 1, 2.4, "amber"],
    [0, 1, 0, 3, 1, 1.6, "amber"],
    [0, 2, 0, 3, 1, 0.8, "amber"],
  ],
);

/** Reviews: a wide block with a bubble-like cube and a small accent. */
export const IsoReviews = make(
  [
    [0, 0, 0, 3, 3, 0.8, "rose"],
    [0.5, 0.5, 0.8, 1.3, 1.3, 1.3, "rose"],
    [1.9, 1.9, 0.8, 0.7, 0.7, 0.7, "amber"],
  ],
);

/** Activity: a short run of bars. */
export const IsoActivity = make(
  [
    [0, 0.3, 0, 0.8, 2.4, 2, "indigo"],
    [1.1, 0.3, 0, 0.8, 2.4, 3, "indigo"],
    [2.2, 0.3, 0, 0.8, 2.4, 1.5, "sky"],
  ],
);

/** Input and output (schema): two blocks joined by a bridge. */
export const IsoSchema = make(
  [
    [0, 0, 0, 1.2, 1.2, 1.2, "violet"],
    [1.2, 0.4, 0, 1.8, 0.4, 0.3, "slate"],
    [2.6, 0.4, 0, 0.4, 1.4, 0.3, "slate"],
    [1.8, 1.8, 0, 1.2, 1.2, 1.2, "amber"],
  ],
);

/** Details: a slab with a tall bar standing on it. */
export const IsoDetails = make(
  [
    [0, 0, 0, 3, 3, 0.5, "slate"],
    [0.5, 0.5, 0.5, 0.8, 2, 1.6, "sky"],
    [1.8, 1.5, 0.5, 0.8, 1, 0.8, "indigo"],
  ],
);
