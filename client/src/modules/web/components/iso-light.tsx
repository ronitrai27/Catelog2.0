import type React from "react";

/* ============================================================
   Light isometric kit: white and soft greys, thin lines, one dark accent.
   Coordinates are [a, b, height]: a runs down-right, b down-left.
   ============================================================ */
export type V3 = [number, number, number];
type Faces = { top: string; left: string; right: string };

export const LIGHT: Faces = { top: "#fbfbfb", left: "#ededed", right: "#f4f4f4" };
export const SOFT: Faces = { top: "#efefef", left: "#dedede", right: "#e7e7e7" };
export const MID: Faces = { top: "#dddddd", left: "#c9c9c9", right: "#d3d3d3" };
export const DARK: Faces = { top: "#6b6b6b", left: "#3a3a3a", right: "#505050" };

const LINE = "#c6c6c6";
export const INK = "#262626";
const COS = 0.866;
const S = 30;
const CX = 150;
const CY = 165;

export const px = ([a, b]: V3) => CX + (a - b) * COS * S;
export const py = ([a, b, c]: V3) => CY + (a + b) * 0.5 * S - c * S;
const pt = (v: V3) => `${px(v).toFixed(1)},${py(v).toFixed(1)}`;
export const poly = (vs: V3[]) => vs.map(pt).join(" ");
export const path = (vs: V3[]) => `M ${vs.map(pt).join(" L ")}`;

/** A block from corner `at`, `w` along a, `d` along b, `h` up. `ghost` draws only dashed edges. */
export function Box({ at: [a, b, c], size: [w, d, h], f = LIGHT, ghost }: { at: V3; size: V3; f?: Faces; ghost?: boolean }) {
  const a1 = a + w;
  const b1 = b + d;
  const c1 = c + h;
  const faces: [V3[], string][] = [
    [[[a, b1, c], [a1, b1, c], [a1, b1, c1], [a, b1, c1]], f.left],
    [[[a1, b, c], [a1, b1, c], [a1, b1, c1], [a1, b, c1]], f.right],
    [[[a, b, c1], [a1, b, c1], [a1, b1, c1], [a, b1, c1]], f.top],
  ];
  return (
    <g stroke={LINE} strokeWidth="1" strokeLinejoin="round" strokeDasharray={ghost ? "4 4" : undefined}>
      {faces.map(([v, fill], i) => (
        <polygon key={i} points={poly(v)} fill={ghost ? "none" : fill} />
      ))}
    </g>
  );
}

/** The flat diamond floor that runs past the edges of the box. */
export function Floor({ level = 0 }: { level?: number }) {
  const n = [-8, -6, -4, -2, 0, 2, 4, 6, 8];
  return (
    <g stroke="#e4e4e4" strokeWidth="1" fill="none">
      {n.map((i) => (
        <path key={`a${i}`} d={path([[i, -8, level], [i, 8, level]])} />
      ))}
      {n.map((i) => (
        <path key={`b${i}`} d={path([[-8, i, level], [8, i, level]])} />
      ))}
    </g>
  );
}

/** A dark connector line across faces, with a ringed node on each listed point. */
export function Wire({ points, nodes = true, dashed }: { points: V3[]; nodes?: boolean; dashed?: boolean }) {
  return (
    <g>
      <path d={path(points)} fill="none" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" className={dashed ? "iso-dash" : undefined} />
      {nodes &&
        points.map((p, i) => <circle key={i} cx={px(p)} cy={py(p)} r="3.6" fill="#6b6b6b" stroke="#fff" strokeWidth="2" />)}
    </g>
  );
}

/** Text lying on a face: the top, or the left / right side. */
export function Label({ at, face = "top", size = 13, children }: { at: V3; face?: "top" | "left" | "right"; size?: number; children: React.ReactNode }) {
  const m = face === "top" ? "0.866 0.5 -0.866 0.5" : face === "left" ? "0.866 0.5 0 1" : "0.866 -0.5 0 1";
  return (
    <text
      transform={`matrix(${m} ${px(at)} ${py(at)})`}
      textAnchor="middle"
      dominantBaseline="middle"
      fontSize={size}
      fill={INK}
      className="font-mono"
    >
      {children}
    </text>
  );
}

/** Two white bars on a side face, reading as lines of text. */
export function Bars({ at: [a, b, c], face = "left", w = 0.9 }: { at: V3; face?: "left" | "right"; w?: number }) {
  return (
    <g stroke="#fff" strokeWidth="4.5" strokeLinecap="round">
      {[0, 1].map((i) => {
        const z = c - i * 0.28;
        const len = i ? w : w * 0.6;
        const end: V3 = face === "left" ? [a + len, b, z] : [a, b - len, z];
        return <path key={i} d={path([[a, b, z], end])} />;
      })}
    </g>
  );
}

/** The square window an illustration sits in; scenes are meant to bleed past its edges. */
export function IsoStage({ label, children, className = "aspect-square w-full" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 300 300" preserveAspectRatio="xMidYMid slice" className={`block ${className}`} role="img" aria-label={label}>
      <rect width="300" height="300" fill="#f7f7f7" />
      {children}
    </svg>
  );
}

export const ISO_CSS = `
  @keyframes iso-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
  @keyframes iso-dash { to { stroke-dashoffset: -20; } }
  .iso-bob { animation: iso-bob 3.6s ease-in-out infinite; }
  .iso-dash { stroke-dasharray: 5 5; animation: iso-dash 1.2s linear infinite; }
  @media (prefers-reduced-motion: reduce) { .iso-bob, .iso-dash { animation: none; } }
`;
