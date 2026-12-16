"use client";

import React, { useId } from "react";
import { useAnimations } from "@/hooks/use-animations";

/**
 * Mascot logos. A mascot is stored in `agent.logoUrl` as a tiny string
 * `mascot:<character>.<eyes>.<color>` (no image upload, no schema change), and rendered as SVG:
 * an app-icon tile with a soft character peeking in from the bottom. The character never changes;
 * creators pick its eyes and the background colour, and only the eyes move.
 */

export const MASCOT_PREFIX = "mascot:";

export type ShapeId = "cloud" | "sunny" | "night" | "storm" | "puff" | "bloom" | "flame" | "ghost";
export type FaceId =
  | "googly" | "squint" | "sparkle"
  | "smug" | "worried" | "sly" | "tired" | "doubt" | "bars"
  | "joy" | "calm" | "blocks" | "dizzy" | "link" | "wince";
export type ColorId =
  | "blue" | "indigo" | "purple" | "pink" | "red" | "peach"
  | "lime" | "green" | "teal" | "cyan" | "ink" | "rainbow";

export type MascotConfig = { shape: ShapeId; face: FaceId; color: ColorId };

/* ───────────────────────── colours ───────────────────────── */

/** `a` → `b` is the daytime background, `a` → `d` the night one. Everything else is mixed from these. */
type Palette = { label: string; a: string; b: string; d: string; stops?: string[] };

const COLORS: Record<ColorId, Palette> = {
  blue: { label: "Blue", a: "#0099ff", b: "#9bbcff", d: "#003060" },
  indigo: { label: "Indigo", a: "#3344ee", b: "#8f9bff", d: "#141a66" },
  purple: { label: "Purple", a: "#8a3ffc", b: "#cfa6ff", d: "#35106e" },
  pink: { label: "Pink", a: "#ff3d9a", b: "#ffb0d8", d: "#6e0f45" },
  red: { label: "Red", a: "#ff4438", b: "#ffab98", d: "#6b1210" },
  peach: { label: "Orange", a: "#ff8324", b: "#ffd08f", d: "#76300a" },
  lime: { label: "Lime", a: "#86c811", b: "#dcf27c", d: "#31520a" },
  green: { label: "Green", a: "#12b85a", b: "#98ecae", d: "#06482a" },
  teal: { label: "Teal", a: "#0bb39c", b: "#93ecd8", d: "#06443f" },
  cyan: { label: "Cyan", a: "#0cb8e0", b: "#9beafa", d: "#06455c" },
  ink: { label: "Midnight", a: "#3a4358", b: "#97a3bd", d: "#0c0f18" },
  rainbow: {
    label: "Rainbow", a: "#8d74ff", b: "#ffa6d8", d: "#3d2a8a",
    stops: ["#4cb4ff", "#8d7bff", "#ff86cf", "#ffc46b"],
  },
};

export const COLOR_IDS = Object.keys(COLORS) as ColorId[];
export const colorLabel = (id: ColorId) => COLORS[id].label;

/** Blend hex `x` towards `y` by `t` (0..1). */
function mix(x: string, y: string, t: number) {
  const n = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const c = [1, 3, 5].map((i) => Math.round(n(x, i) + (n(y, i) - n(x, i)) * t).toString(16).padStart(2, "0"));
  return `#${c.join("")}`;
}

/** CSS background for a colour swatch button. */
export function swatchBackground(id: ColorId): string {
  const c = COLORS[id];
  return `linear-gradient(120deg, ${(c.stops ?? [c.a, c.b]).join(", ")})`;
}
/** Pale version of the colour, like the character's own body (behind the eye options). */
export const tintBackground = (id: ColorId) => mix(COLORS[id].a, "#ffffff", 0.84);

/* ───────────────────────── characters ───────────────────────── */

/** iOS-style continuous-corner tile. */
const TILE =
  "M0 50 C0 16 4 7.5 12.5 3.6 C20 0.2 31 0 50 0 C69 0 80 0.2 87.5 3.6 C96 7.5 100 16 100 50 C100 84 96 92.5 87.5 96.4 C80 99.8 69 100 50 100 C31 100 20 99.8 12.5 96.4 C4 92.5 0 84 0 50 Z";

const CLOUD =
  "M-12 52 C-7 48.6 -1 47.4 6.2 47.3 C10 41 18 32.8 26.2 32.8 C29.4 32.8 32 34 33.8 35.9 C41 28.4 51 22.9 62.8 22.9 C81 22.9 93 38 93 57 C93 61 92.6 64.6 91.7 67.9 C95.2 69.4 98 72.2 100 75.6 C106 82 112 90 112 112 H-12 Z";

const FLAME =
  "M8 112 C-2 88 6 69 20 58 C29 51 33 43 32 31 C31.8 27.6 34.6 26 37.4 27.8 C45 32.6 50 39 52 46.5 C57 41.6 59.6 34 58.6 24 C58.3 20.4 61.6 18.8 64.6 21 C84 35 98 56 96 80 C95.2 92 92 102 88 112 Z";

const PUFF =
  "M11 112 C8 98 9.5 90 13.2 84 C17 78 18.6 74 17.6 68 C15.6 56 21 47 32.5 46.3 C39 46 42 43.6 45 39.6 C51 31 62 29.4 69.2 35.4 C74 39.4 77 40.5 82 40 C91 39.1 97 43.6 101 51.5 C106 62 112 80 112 112 Z";

const GHOST =
  "M13 112 C15 102 15.4 95 14.6 89.6 C8 90.4 2.6 85 4 78.6 C5.4 73 12 73.6 15.4 69 C17 44 29 23.5 52 23.5 C75 23.5 85 43 85.6 67 C88.6 71 95.6 70.4 97 76.6 C98.2 83.4 92.6 88 86.6 87.4 C86 96 87 104 89 112 Z";

/** A flower outline: `n` round petals around a centre. */
function petals(n: number, cx: number, cy: number, r: number, rot: number) {
  const step = (Math.PI * 2) / n;
  const at = (i: number) => `${(cx + r * Math.cos(rot + i * step)).toFixed(2)} ${(cy + r * Math.sin(rot + i * step)).toFixed(2)}`;
  const petal = (r * Math.sin(step / 2) * 1.12).toFixed(2);
  let d = `M${at(0)}`;
  for (let i = 1; i <= n; i++) d += ` A${petal} ${petal} 0 0 1 ${at(i)}`;
  return `${d} Z`;
}

const MOON =
  "M21.6 7 C23.2 6.2 24.4 7.6 23.6 9.2 C19 19 22 30 30 36 C39 42.5 50 40.5 57 34 C58.5 32.8 60.2 34 59.6 35.8 C56 47.5 46.5 55 35 55 C20 55 9.2 44 9.2 29.5 C9.2 19.5 14 11 21.6 7 Z";
const BOLT = "M80 6 L60 35 H71 L63 60 L91 27 H78.5 L88 6 Z";

type Character = {
  label: string;
  body: string;
  /** glass: translucent with a white rim. paper: pale and solid, with contour bands behind it. */
  kind: "glass" | "paper";
  sky: "day" | "night" | "sunrise" | "flat";
  /** Something in the sky, seen sharp above the character and blurred through it. */
  prop?: "sun" | "moon" | "bolt";
  flip?: boolean;
  /** Where the eyes sit: centre, tilt and scale. */
  face: { x: number; y: number; rot?: number; s?: number };
};

const SHAPES: Record<ShapeId, Character> = {
  cloud: { label: "Cloud", body: CLOUD, kind: "glass", sky: "day", face: { x: 46, y: 69 } },
  sunny: { label: "Sunny", body: CLOUD, kind: "glass", sky: "sunrise", prop: "sun", face: { x: 43.3, y: 70.5 } },
  night: { label: "Night", body: CLOUD, kind: "glass", sky: "night", prop: "moon", face: { x: 43.3, y: 70.5 } },
  storm: { label: "Storm", body: CLOUD, kind: "glass", sky: "night", prop: "bolt", flip: true, face: { x: 55, y: 70.5 } },
  puff: { label: "Puff", body: PUFF, kind: "paper", sky: "flat", face: { x: 61.5, y: 76.5, rot: -14, s: 1.05 } },
  bloom: { label: "Bloom", body: petals(9, 47, 82, 43, -Math.PI / 2 - 0.35), kind: "paper", sky: "flat", face: { x: 47, y: 72, rot: 6, s: 1.05 } },
  flame: { label: "Flame", body: FLAME, kind: "glass", sky: "day", face: { x: 51, y: 73 } },
  ghost: { label: "Ghost", body: GHOST, kind: "paper", sky: "flat", face: { x: 50, y: 61, s: 1.05 } },
};

export const SHAPE_IDS = Object.keys(SHAPES) as ShapeId[];
export const shapeLabel = (id: ShapeId) => SHAPES[id].label;

/** Everything except the eyes. Static, so it is painted once. */
function Scene({ shape, color, uid }: { shape: ShapeId; color: ColorId; uid: string }) {
  const s = SHAPES[shape];
  const p = COLORS[color];
  const id = (k: string) => `${uid}${k}`;
  const ref = (k: string) => `url(#${uid}${k})`;
  const night = s.sky === "night";

  const sky =
    s.sky === "night" ? [p.a, mix(p.a, p.d, 0.55), p.d]
    : s.sky === "sunrise" ? [p.a, mix(p.a, "#f0ff8c", 0.5), "#f0ff8c"]
    : s.sky === "flat" ? (p.stops ?? [p.a, p.a])
    : (p.stops ?? [p.a, mix(p.a, p.b, 0.55), p.b]);

  // the light inside a glass body: strongest in the middle, pale towards the bottom
  const glass = night
    ? [mix(p.a, p.d, 0.28), mix(mix(p.a, p.d, 0.45), "#9a9aa6", 0.45), mix(mix(p.a, p.d, 0.5), "#9a8f98", 0.6)]
    : s.sky === "sunrise"
      ? ["#cfe283", "#f2fb8e", "#fbffb0"]
      : [mix(p.a, "#ffffff", 0.2), mix(mix(p.a, p.b, 0.45), "#ffffff", 0.32), mix(p.b, "#ffffff", 0.35)];

  const prop =
    s.prop === "sun" ? <circle cx="33" cy="38.5" r="25.4" />
    : s.prop === "moon" ? <path d={MOON} />
    : s.prop === "bolt" ? <path d={BOLT} strokeWidth="4" strokeLinejoin="round" stroke={ref("prop")} />
    : null;
  const propColors = s.prop === "moon" ? ["#f3f0ff", "#d9dcff"] : ["#fbff52", "#f6c33a"];
  const propGlow = s.prop === "moon" ? mix(p.b, "#ffffff", 0.25) : "#ffb62e";
  const flip = s.flip ? "matrix(-1 0 0 1 100 0)" : undefined;

  return (
    <>
      <defs>
        <clipPath id={id("tile")}><path d={TILE} /></clipPath>
        <clipPath id={id("body")}><path d={s.body} transform={flip} /></clipPath>
        <linearGradient id={id("sky")} x1="0.05" y1="0.12" x2="1" y2={s.sky === "sunrise" ? "0.62" : "0.5"}>
          {sky.map((c, i) => <stop key={i} offset={i / (sky.length - 1)} stopColor={c} />)}
        </linearGradient>
        <radialGradient id={id("glass")} gradientUnits="userSpaceOnUse" cx="51" cy="55" r="62">
          <stop offset="0" stopColor={glass[0]} />
          <stop offset="0.62" stopColor={glass[1]} />
          <stop offset="1" stopColor={glass[2]} />
        </radialGradient>
        <linearGradient id={id("rim")} x1="0" y1="0" x2="1" y2="0.35">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity={night ? 0.45 : 0.85} />
        </linearGradient>
        <linearGradient id={id("paper")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={mix(p.a, "#ffffff", 0.93)} />
          <stop offset="1" stopColor={mix(p.a, "#ffffff", 0.8)} />
        </linearGradient>
        <linearGradient id={id("prop")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={propColors[0]} />
          <stop offset="1" stopColor={propColors[1]} />
        </linearGradient>
        {[["soft", 4.6], ["edge", 2], ["haze", 3.4]].map(([k, sd]) => (
          <filter key={k} id={id(String(k))} filterUnits="userSpaceOnUse" x="-30" y="-30" width="160" height="160">
            <feGaussianBlur stdDeviation={sd} />
          </filter>
        ))}
      </defs>

      <g clipPath={ref("tile")}>
        <rect width="100" height="100" fill={ref("sky")} />

        {s.kind === "glass" ? (
          <>
            {prop && <g fill={ref("prop")}>{prop}</g>}
            <path d={s.body} transform={flip} fill={ref("glass")} />
            <g clipPath={ref("body")}>
              {prop && (
                <g fill={propGlow} opacity={s.prop === "moon" ? 0.85 : 0.8} filter={ref("haze")} transform="translate(0 2)">
                  {s.prop === "bolt" ? <path d={BOLT} /> : prop}
                </g>
              )}
              <path d={s.body} transform={flip} fill="none" stroke={ref("rim")} strokeWidth="15" filter={ref("soft")} />
              <path d={s.body} transform={flip} fill="none" stroke="#fff" strokeOpacity={night ? 0.35 : 0.6} strokeWidth="3" filter={ref("edge")} />
            </g>
          </>
        ) : (
          <>
            {[42, 27, 13.5].map((w) => (
              <path key={w} d={s.body} fill="none" stroke="#fff" strokeOpacity="0.085" strokeWidth={w} strokeLinejoin="round" />
            ))}
            <path d={s.body} fill={ref("paper")} />
            <g clipPath={ref("body")}>
              <path d={s.body} fill="none" stroke={mix(p.a, "#ffffff", 0.45)} strokeOpacity="0.55" strokeWidth="4" filter={ref("edge")} />
            </g>
            <path d={TILE} fill="none" stroke="#fff" strokeOpacity="0.4" strokeWidth="2.4" filter={ref("edge")} />
          </>
        )}
      </g>
    </>
  );
}

/* ───────────────────────── eyes ───────────────────────── */

const INK = "#08090d";
const E = 14.4; // half the distance between the eyes

/** How the moving part of an eye is wrapped, so every face shares the same glance and cursor tracking. */
type Move = (el: React.ReactNode, reach: number) => React.ReactNode;
type FaceDef = { label: string; blink: boolean; render: (move: Move, uid: string, tint: string) => React.ReactNode };

const line = (d: string, w = 4) => (
  <path d={d} stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" fill="none" />
);
const block = (x: number, y: number, w: number, h: number, r: number, rot = 0) => (
  <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={r} fill="currentColor" transform={rot ? `rotate(${rot} ${x} ${y})` : undefined} />
);
/** Draws the left eye and its mirror image. */
const pair = (el: React.ReactNode) => (
  <>
    <g transform={`translate(${-E} 0)`}>{el}</g>
    <g transform={`translate(${E} 0) scale(-1 1)`}>{el}</g>
  </>
);

/** Drawn eyes: the whole eye drifts (in `currentColor`). Googly ones: only the pupil does. */
const drawn = (label: string, el: React.ReactNode, blink = false): FaceDef => ({
  label, blink, render: (move) => move(<g transform="scale(1.14)">{el}</g>, 3),
});

const SQUINT = "M0.6 -8.6 L20.6 -11.4 C25.4 -12 27.4 -8.6 28 -4.6 L28.8 2.8 L2.8 6.8 Z";
const STAR = "M0 -3.4 Q0.5 -0.5 3.4 0 Q0.5 0.5 0 3.4 Q-0.5 0.5 -3.4 0 Q-0.5 -0.5 0 -3.4 Z";

const FACES: Record<FaceId, FaceDef> = {
  googly: {
    label: "Googly", blink: true,
    render: (move, uid) => (
      <>
        {[-E, E].map((x) => <ellipse key={x} cx={x} rx="12.8" ry="13" fill={`url(#${uid}white)`} />)}
        {move([-E, E].map((x) => <circle key={x} cx={x} r="7.7" fill={INK} />), 4.6)}
      </>
    ),
  },
  squint: {
    label: "Squint", blink: true,
    render: (move, uid) => (
      <>
        <clipPath id={`${uid}sq`}><path d={SQUINT} /></clipPath>
        <circle cx="-9" r="12.9" fill={`url(#${uid}white)`} />
        <path d={SQUINT} fill="#f3fbff" />
        {move(<circle cx="-7" r="7.7" fill={INK} />, 4.2)}
        <g clipPath={`url(#${uid}sq)`}>{move(<circle cx="14.6" cy="-0.4" r="7.7" fill={INK} />, 4.2)}</g>
      </>
    ),
  },
  sparkle: {
    label: "Sparkle", blink: true,
    render: (move, uid, tint) => (
      <>
        {[-E, E].map((x) => <circle key={x} cx={x} r="12.8" fill="#fff" />)}
        {move(
          [-E, E].map((x) => (
            <g key={x} transform={`translate(${x} 0)`}>
              <circle r="10.2" fill={`url(#${uid}iris)`} />
              <path d={STAR} fill="#fff" transform="translate(2.6 -4.6)" />
              <circle cx="6.6" cy="-2.6" r="1" fill="#fff" />
            </g>
          )),
          2.4,
        )}
        <g stroke={tint} strokeWidth="2" strokeLinecap="round" fill="none">
          <path d="M-22.6 -13.6 Q-19 -17.6 -13.8 -17.4" />
          <path d="M11.6 -17.6 Q16.6 -19 21.4 -15.4" />
        </g>
      </>
    ),
  },
  smug: drawn("Smug", pair(line("M-9.4 -4 Q-3.6 2.8 8 2.8"))),
  worried: drawn("Worried", pair(<>{block(0, 3, 5.4, 16, 1.2)}{line("M-6 -9.2 Q-2 -12.8 5 -12.6", 2.4)}</>), true),
  sly: drawn("Sly", <>
    {line("M-23.4 -2.2 L-7.6 2", 3)}
    <g transform={`rotate(14 ${-E + 2} 2)`}><rect x={-E - 4.4} y="-0.6" width="14.6" height="6.4" rx="1.8" fill="currentColor" /></g>
    {block(E, 0, 15, 14, 4)}
  </>),
  tired: drawn("Grumpy", pair(<>{line("M-9.6 -6.2 Q-5.2 -0.6 7 -0.6", 2.8)}<path d="M-5.4 -1.6 H8.4 V4.6 Q8.4 6 7 6 H-4 Q-5.4 6 -5.4 4.6 Z" fill="currentColor" /></>)),
  doubt: drawn("Doubtful", <>
    {line("M-24.6 4 L-5.8 -1.2", 2.8)}
    <path d="M-17.6 2.6 L-4.4 -1.2 V5 Q-4.4 6.4 -5.8 6.4 H-15.6 Q-17.6 5.4 -17.6 2.6 Z" fill="currentColor" />
    {line("M8.8 -5.6 L26.4 -9.6", 2.8)}
    <path d="M7.4 -5.6 L20.6 -8.8 V5 Q20.6 6.4 19.2 6.4 H8.8 Q7.4 6.4 7.4 5 Z" fill="currentColor" />
  </>),
  bars: drawn("Awake", pair(block(0, 0, 6.2, 19, 1.4)), true),
  joy: drawn("Happy", pair(line("M-8 3.4 Q0 -7 8 3.4"))),
  calm: drawn("Calm", pair(line("M-7.6 -1.4 Q0 7 7.6 -1.4", 3.6))),
  blocks: drawn("Blocky", pair(block(0, 0, 12.4, 14.4, 3.6)), true),
  dizzy: drawn("Dizzy", pair(line("M-6.4 -6.4 L6.4 6.4 M6.4 -6.4 L-6.4 6.4"))),
  link: drawn("Huggy", <>{line(`M${-E} 0 H${E}`, 1.6)}<circle cx={-E} r="5.4" fill="currentColor" /><circle cx={E} r="5.4" fill="currentColor" /></>, true),
  wince: drawn("Wince", pair(line("M-7 -6.4 L7 0 L-7 6.4"))),
};

export const FACE_IDS = Object.keys(FACES) as FaceId[];
export const faceLabel = (id: FaceId) => FACES[id].label;

/* ───────────────────────── encode / decode ───────────────────────── */

export const DEFAULT_MASCOT: MascotConfig = { shape: "cloud", face: "googly", color: "blue" };

/** Ids saved by the first generation of mascots, shown as their closest new equivalent. */
const OLD_SHAPES: Record<string, ShapeId> = {
  blob: "puff", star: "bloom", heart: "sunny", diamond: "night", shield: "storm", drop: "flame", hex: "ghost",
};
const OLD_FACES: Record<string, FaceId> = {
  happy: "bars", dot: "googly", wide: "googly", sleepy: "calm", wink: "sly", grumpy: "tired",
  curious: "doubt", cool: "smug", shock: "worried", cute: "joy", spark: "sparkle",
};

export function isMascotUrl(url?: string | null): url is string {
  return !!url && url.startsWith(MASCOT_PREFIX);
}

export function encodeMascot(c: MascotConfig): string {
  return `${MASCOT_PREFIX}${c.shape}.${c.face}.${c.color}`;
}

export function parseMascot(url?: string | null): MascotConfig | null {
  if (!isMascotUrl(url)) return null;
  const [s = "", f = "", color = ""] = url.slice(MASCOT_PREFIX.length).split(".");
  const shape = OLD_SHAPES[s] ?? s;
  const face = OLD_FACES[f] ?? f;
  if (!(shape in SHAPES) || !(face in FACES) || !(color in COLORS)) return null;
  return { shape: shape as ShapeId, face: face as FaceId, color: color as ColorId };
}

/** Deterministic starter mascot from a name, so a fresh agent opens the picker on something nice. */
export function mascotFromName(name: string): MascotConfig {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return {
    shape: SHAPE_IDS[h % SHAPE_IDS.length],
    face: FACE_IDS[(h >>> 3) % FACE_IDS.length],
    color: COLOR_IDS[(h >>> 6) % COLOR_IDS.length],
  };
}

export function randomMascot(): MascotConfig {
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  return { shape: pick(SHAPE_IDS), face: pick(FACE_IDS), color: pick(COLOR_IDS) };
}

/* ───────────────────────── components ───────────────────────── */

/** Eyes in their own coordinates, centred on 0,0. `look` (-1..1) overrides the idle glance. */
function Eyes({ face, color, uid, animated, look }: {
  face: FaceId;
  color: ColorId;
  uid: string;
  animated: boolean;
  look?: { x: number; y: number } | null;
}) {
  const f = FACES[face];
  const p = COLORS[color];
  // a different starting point per mascot, so a page of them never blinks in unison
  let n = 0;
  for (let i = 0; i < uid.length; i++) n = (n * 31 + uid.charCodeAt(i)) % 97;
  const delay = { animationDelay: `${-(n / 10).toFixed(1)}s` };

  const move: Move = (el, reach) => {
    if (look) {
      const len = Math.max(1, Math.hypot(look.x, look.y));
      return (
        <g style={{ transform: `translate(${((look.x / len) * reach).toFixed(2)}px, ${((look.y / len) * reach).toFixed(2)}px)`, transition: "transform 120ms ease-out" }}>
          {el}
        </g>
      );
    }
    return (
      <g className={animated ? "mascot-glance" : undefined} style={{ "--reach": `${reach}px`, ...delay } as React.CSSProperties}>
        {el}
      </g>
    );
  };

  return (
    <>
      <defs>
        <radialGradient id={`${uid}white`} cx="0.5" cy="0.4" r="0.62">
          <stop offset="0.6" stopColor="#f6fdff" />
          <stop offset="0.86" stopColor="#e6f5fc" />
          <stop offset="1" stopColor="#a9c3d6" />
        </radialGradient>
        <linearGradient id={`${uid}iris`} x1="0.2" y1="0" x2="0.6" y2="1">
          <stop offset="0.25" stopColor={mix(p.d, "#05060f", 0.6)} />
          <stop offset="1" stopColor={mix(p.a, p.d, 0.25)} />
        </linearGradient>
      </defs>
      <g className={animated && f.blink ? "mascot-blink" : undefined} style={delay}>
        {f.render(move, uid, mix(p.a, p.d, 0.35))}
      </g>
    </>
  );
}

/** `animated`: the eyes glance around and blink (unless "Load animations" is off). `look`: the eyes follow this offset instead (-1..1). */
export function Mascot({
  shape,
  face,
  color,
  animated: wanted = true,
  look,
  className = "size-full",
}: MascotConfig & {
  animated?: boolean;
  look?: { x: number; y: number } | null;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [allowed] = useAnimations();
  const animated = wanted && allowed;
  const at = SHAPES[shape].face;

  return (
    <span className={`relative block ${className}`} aria-hidden>
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full">
        <Scene shape={shape} color={color} uid={uid} />
      </svg>
      {/* a layer of its own, so moving the eyes never repaints the blurred scene behind them */}
      <svg viewBox="0 0 100 100" className={`absolute inset-0 size-full ${animated ? "will-change-transform" : ""}`}>
        {/* drawn eyes turn light on the dark characters */}
        <g
          transform={`translate(${at.x} ${at.y}) rotate(${at.rot ?? 0}) scale(${at.s ?? 1})`}
          color={SHAPES[shape].sky === "night" ? "#f4f9ff" : INK}
        >
          <Eyes face={face} color={color} uid={`${uid}e`} animated={animated} look={look} />
        </g>
      </svg>
    </span>
  );
}

/** Just the eyes, for the eye picker. */
export function MascotEyes({ face, color, className = "size-full" }: { face: FaceId; color: ColorId; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="-36 -22 72 44" className={className} color={INK} aria-hidden>
      <Eyes face={face} color={color} uid={uid} animated={false} />
    </svg>
  );
}
