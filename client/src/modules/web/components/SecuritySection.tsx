"use client";

import { HeadingEnd } from "./HeadingMascot";
import type React from "react";
import { useState } from "react";
import { motion } from "framer-motion";

/* ============================================================
   Isometric toolkit (same projection + palette as McpSection)
   ============================================================ */
type V3 = [number, number, number];
type Faces = { top: string; left: string; right: string };

const COS = 0.866;
const INK = "#241f4a";
const VIO: Faces = { top: "#f5f3ff", left: "#7c6df2", right: "#c4b5fd" };
const DEEP: Faces = { top: "#a78bfa", left: "#5b4bd6", right: "#8b7cf6" };
const SOFT: Faces = { top: "#ffffff", left: "#c4b5fd", right: "#ede9fe" };
const LILAC: Faces = { top: "#ede9fe", left: "#8b7cf6", right: "#c4b5fd" };

const W = 520;
const H = 830;
const S = 26;
const CX = W / 2;
const CY = 690;

const sx = ([a, b]: V3) => CX + (a - b) * COS * S;
const sy = ([a, b, c]: V3) => CY + (a + b) * 0.5 * S - c * S;
const pt = (v: V3) => `${sx(v).toFixed(1)},${sy(v).toFixed(1)}`;
const poly = (vs: V3[]) => vs.map(pt).join(" ");

function Box({ at: [x0, y0, z0], size: [w, d, h], c = VIO }: { at: V3; size: V3; c?: Faces }) {
  const x1 = x0 + w;
  const y1 = y0 + d;
  const z1 = z0 + h;
  return (
    <g stroke={INK} strokeWidth="1" strokeLinejoin="round">
      <polygon points={poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]])} fill={c.left} />
      <polygon points={poly([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]])} fill={c.right} />
      <polygon points={poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]])} fill={c.top} />
    </g>
  );
}

function Disc({ at, r, t = 0.18, c = LILAC }: { at: V3; r: number; t?: number; c?: Faces }) {
  const rx = r * S * 1.2247;
  const ry = r * S * 0.7071;
  const X = sx(at);
  const yb = sy(at);
  const yt = sy([at[0], at[1], at[2] + t]);
  return (
    <g stroke={INK} strokeWidth="1">
      <path d={`M ${X - rx} ${yt} L ${X - rx} ${yb} A ${rx} ${ry} 0 0 0 ${X + rx} ${yb} L ${X + rx} ${yt}`} fill={c.left} />
      <ellipse cx={X} cy={yt} rx={rx} ry={ry} fill={c.top} />
    </g>
  );
}

/* ============================================================
   Layers (bottom → top). Each slab is 8×8 units, centred.
   ============================================================ */
const HALF = 4;
const STEP = 4.2;
const SLAB = 0.32;

/** z of each layer's base; index 0 is the top layer (Consent). */
const Z = [5, 4, 3, 2, 1, 0].map((i) => i * STEP);

function Slab({ z, h = SLAB, c = SOFT }: { z: number; h?: number; c?: Faces }) {
  return <Box at={[-HALF, -HALF, z]} size={[HALF * 2, HALF * 2, h]} c={c} />;
}

/** 06 · Hardened Agent Runtime: a chip base with pins on both front edges. */
function RuntimeLayer({ z }: { z: number }) {
  const h = 0.6;
  const pins = Array.from({ length: 11 }, (_, i) => -3.5 + i * 0.7);
  return (
    <g>
      <Slab z={z} h={h} c={LILAC} />
      {pins.map((x) => (
        <Box key={`l${x}`} at={[x - 0.12, HALF, z + 0.12]} size={[0.24, 0.45, 0.2]} c={SOFT} />
      ))}
      {pins.map((y) => (
        <Box key={`r${y}`} at={[HALF, y - 0.12, z + 0.12]} size={[0.45, 0.24, 0.2]} c={SOFT} />
      ))}
      <Box at={[-2.8, -2.8, z + h]} size={[5.6, 5.6, 0.14]} c={SOFT} />
      {[
        [-2.2, -2.2],
        [1.2, -2.2],
        [-2.2, 1.2],
      ].map(([x, y]) => (
        <Box key={`${x}${y}`} at={[x, y, z + h + 0.14]} size={[1, 1, 0.22]} c={VIO} />
      ))}
      <Box at={[0.9, 0.9, z + h + 0.14]} size={[1.4, 1.4, 0.3]} c={DEEP} />
    </g>
  );
}

/** 05 · Sealed Key Vault: a recessed core ringed by sealed cells. */
function VaultLayer({ z }: { z: number }) {
  const top = z + SLAB;
  const ring: [number, number][] = [
    [-2.9, -2.9], [-0.25, -2.9], [2.4, -2.9],
    [-2.9, -0.25], [2.4, -0.25],
    [-2.9, 2.4], [-0.25, 2.4], [2.4, 2.4],
  ];
  return (
    <g>
      <Slab z={z} c={SOFT} />
      <polygon points={poly([[-1.6, -1.6, top], [1.6, -1.6, top], [1.6, 1.6, top], [-1.6, 1.6, top]])} fill="#2a2560" stroke={INK} />
      <polygon points={poly([[-1.0, -1.0, top], [1.0, -1.0, top], [1.0, 1.0, top], [-1.0, 1.0, top]])} fill="#120f2e" stroke={INK} strokeOpacity="0.6" />
      {ring.map(([x, y]) => (
        <Box key={`${x}${y}`} at={[x, y, top]} size={[0.5, 0.5, 0.35]} c={VIO} />
      ))}
    </g>
  );
}

/** 04 · Private Proxy Gateway: a routing grid around a closed central relay. */
function GatewayLayer({ z }: { z: number }) {
  const top = z + SLAB;
  const lanes = [-2.4, 0, 2.4];
  return (
    <g>
      <Slab z={z} c={SOFT} />
      {lanes.map((y) => (
        <Box key={`x${y}`} at={[-3.5, y - 0.07, top]} size={[7, 0.14, 0.06]} c={LILAC} />
      ))}
      {lanes.map((x) => (
        <Box key={`y${x}`} at={[x - 0.07, -3.5, top + 0.06]} size={[0.14, 7, 0.06]} c={LILAC} />
      ))}
      {lanes.flatMap((x) =>
        lanes.map((y) =>
          x === 0 && y === 0 ? null : (
            <Box key={`n${x}${y}`} at={[x - 0.28, y - 0.28, top + 0.12]} size={[0.56, 0.56, 0.18]} c={SOFT} />
          ),
        ),
      )}
      <Box at={[-0.75, -0.75, top + 0.12]} size={[1.5, 1.5, 0.9]} c={DEEP} />
    </g>
  );
}

/** 03 · Durable Execution Engine: an array of processing cells. */
function EngineLayer({ z }: { z: number }) {
  const top = z + SLAB;
  const cells: { i: number; j: number }[] = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) cells.push({ i, j });
  cells.sort((a, b) => a.i + a.j - (b.i + b.j));
  return (
    <g>
      <Slab z={z} c={SOFT} />
      {cells.map(({ i, j }) => {
        const hot = (i === 1 && j === 2) || (i === 2 && j === 1);
        return (
          <Box
            key={`${i}${j}`}
            at={[-3 + i * 1.6, -3 + j * 1.6, top]}
            size={[1.0, 1.0, hot ? 0.55 : 0.32]}
            c={hot ? DEEP : (i + j) % 2 ? LILAC : SOFT}
          />
        );
      })}
    </g>
  );
}

/** 02 · Escrow Core: held credits, one stack taller than the rest. */
function EscrowLayer({ z }: { z: number }) {
  const top = z + SLAB;
  const spots = [-2.4, 0, 2.4];
  const order = spots.flatMap((x) => spots.map((y) => [x, y] as [number, number])).sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
  return (
    <g>
      <Slab z={z} c={SOFT} />
      {order.map(([x, y]) => {
        const n = x === 0 && y === 0 ? 4 : 1;
        return (
          <g key={`${x}${y}`}>
            {Array.from({ length: n }).map((_, k) => (
              <Disc key={k} at={[x, y, top + k * 0.2]} r={0.72} c={k === n - 1 && n > 1 ? DEEP : LILAC} />
            ))}
          </g>
        );
      })}
    </g>
  );
}

/** 01 · Consent Shield: the top cap with a raised approval key. */
function ConsentLayer({ z }: { z: number }) {
  const top = z + 0.42;
  return (
    <g>
      <Slab z={z} h={0.42} c={SOFT} />
      <Box at={[-1.4, -1.4, top]} size={[2.8, 2.8, 0.2]} c={LILAC} />
      <Box at={[-0.8, -0.8, top + 0.2]} size={[1.6, 1.6, 0.45]} c={DEEP} />
      <Box at={[-3.4, -3.4, top]} size={[0.6, 0.6, 0.12]} c={VIO} />
      <Box at={[2.8, 2.8, top]} size={[0.6, 0.6, 0.12]} c={VIO} />
    </g>
  );
}

/* ============================================================
   Content
   ============================================================ */
type Layer = { title: string; tagline: string; text: string; Art: (p: { z: number }) => React.ReactElement };

const LAYERS: Layer[] = [
  {
    title: "Consent Shield",
    tagline: "Nothing runs without your say.",
    text: "Every assistant that connects to Catelog needs your explicit permission and can only do what you allowed. Runs above your auto-approve limit wait for you to approve them, and unanswered requests expire on their own.",
    Art: ConsentLayer,
  },
  {
    title: "Escrow Core",
    tagline: "Pay only for results that arrive.",
    text: "Each run is quoted up front, and the quoted amount is held, not spent. Credits are charged only when the agent's output matches the format it promised. If a run fails, times out or returns the wrong shape, the hold is released and nothing is charged.",
    Art: EscrowLayer,
  },
  {
    title: "Durable Execution Engine",
    tagline: "Runs that survive the unexpected.",
    text: "Every run executes on a crash-resilient engine that tracks it from start to finish. If anything goes down mid-run, the run is closed cleanly and your credits are returned. Runs are never retried behind your back, so you're never charged twice.",
    Art: EngineLayer,
  },
  {
    title: "Private Proxy Gateway",
    tagline: "Agents stay private. Buyers stay protected.",
    text: "Every call goes through the Catelog gateway, so buyers never see where an agent is hosted. Each request is checked for identity, size, rate and the creator's own limits before it reaches the agent.",
    Art: GatewayLayer,
  },
  {
    title: "Sealed Key Vault",
    tagline: "Keys that even we can't read.",
    text: "Creator keys are sealed so that only the execution layer can open them. Every request to an agent is signed and timestamped. Calls to private or internal networks are blocked.",
    Art: VaultLayer,
  },
  {
    title: "Hardened Agent Runtime",
    tagline: "Protected right where the agent runs.",
    text: "Agents built with the Catelog SDK check every request before running it. Replayed or expired calls are rejected, and concurrency limits, rate limits and hard deadlines keep each agent fast, fair and under the creator's control.",
    Art: RuntimeLayer,
  },
];

/** Screen y of a layer's side corners (both corners share it), as a % of the stage height. */
const anchorY = (i: number) => {
  const h = i === 0 ? 0.42 : i === 5 ? 0.6 : SLAB;
  return sy([-HALF, HALF, Z[i] + h]);
};
const anchorPct = (i: number) => (anchorY(i) / H) * 100;
const onRight = (i: number) => i % 2 === 0;

/* ============================================================
   Section
   ============================================================ */
function Label({ i, layer, active, onEnter }: { i: number; layer: Layer; active: number | null; onEnter: (i: number | null) => void }) {
  const right = onRight(i);
  const dim = active !== null && active !== i;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover only highlights the matching layer
    <div
      onMouseEnter={() => onEnter(i)}
      onMouseLeave={() => onEnter(null)}
      className={`absolute flex w-full -translate-y-[22px] items-start gap-3 transition-opacity duration-300 ${right ? "left-0 flex-row" : "right-0 flex-row-reverse text-right"} ${dim ? "opacity-45" : "opacity-100"}`}
      style={{ top: `${anchorPct(i)}%` }}
    >
      <span aria-hidden className="mt-[22px] h-px w-10 shrink-0 bg-neutral-300 xl:w-14" />
      <div className="max-w-[19rem]">
        <p className="font-mono text-[11px] tracking-[0.16em] text-indigo-500">{String(i + 1).padStart(2, "0")}</p>
        <h3 className="mt-1 text-[15px] font-semibold text-foreground">{layer.title}</h3>
        <p className="text-[13px] font-medium text-neutral-500">{layer.tagline}</p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{layer.text}</p>
      </div>
    </div>
  );
}

function Stack({ active, onEnter }: { active: number | null; onEnter?: (i: number | null) => void }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Catelog security layers">
      <defs>
        <pattern id="sec-g" width="45" height="26" patternUnits="userSpaceOnUse">
          <path d="M0 13 L22.5 0 L45 13 L22.5 26 Z" fill="none" stroke="#8b7cf6" strokeOpacity="0.1" />
        </pattern>
        <radialGradient id="sec-f" cx="50%" cy="72%" r="50%">
          <stop offset="40%" stopColor="#fff" />
          <stop offset="100%" stopColor="#000" />
        </radialGradient>
        <mask id="sec-m" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
          <rect width={W} height={H} fill="url(#sec-f)" />
        </mask>
      </defs>
      <rect width={W} height={H} fill="url(#sec-g)" mask="url(#sec-m)" />

      {/* floor shadow */}
      <polygon
        points={poly([[-HALF + 0.6, -HALF + 0.6, 0], [HALF + 1.2, -HALF + 0.6, 0], [HALF + 1.2, HALF + 1.2, 0], [-HALF + 0.6, HALF + 1.2, 0]])}
        fill="#1b1740"
        opacity="0.08"
      />

      {/* vertical guides through the stack */}
      {[[-HALF, HALF], [HALF, -HALF], [HALF, HALF]].map(([x, y]) => (
        <path
          key={`${x}${y}`}
          d={`M ${sx([x, y, 0])} ${sy([x, y, 0])} L ${sx([x, y, Z[0]])} ${sy([x, y, Z[0]])}`}
          stroke="#8b7cf6"
          strokeOpacity="0.35"
          strokeDasharray="3 5"
        />
      ))}

      {/* leader lines to the labels */}
      {LAYERS.map((_, i) => {
        const y = anchorY(i);
        const xCorner = onRight(i) ? sx([HALF, -HALF, 0]) : sx([-HALF, HALF, 0]);
        const xEdge = onRight(i) ? W : 0;
        return (
          <g key={`lead${i}`} opacity={active === null || active === i ? 1 : 0.35} style={{ transition: "opacity .3s" }}>
            <path d={`M ${xCorner} ${y} L ${xEdge} ${y}`} stroke="#a3a3a3" strokeDasharray="2 4" />
            <circle cx={xCorner} cy={y} r="3" fill="#6d5ef0" stroke="#fff" strokeWidth="1.4" />
          </g>
        );
      })}

      {/* layers, bottom first so upper layers overlap lower ones */}
      {LAYERS.map((l, i) => ({ l, i }))
        .reverse()
        .map(({ l, i }) => (
          <g
            key={l.title}
            className="sec-float"
            style={{ animationDelay: `${i * 0.25}s`, cursor: onEnter ? "pointer" : undefined }}
            onMouseEnter={onEnter ? () => onEnter(i) : undefined}
            onMouseLeave={onEnter ? () => onEnter(null) : undefined}
          >
            <g
              style={{
                transform: active === i ? "translateY(-10px)" : "translateY(0)",
                opacity: active === null || active === i ? 1 : 0.55,
                transition: "transform .35s ease, opacity .3s ease",
              }}
            >
              <l.Art z={Z[i]} />
            </g>
          </g>
        ))}
    </svg>
  );
}

export default function SecuritySection() {
  const [active, setActive] = useState<number | null>(null);

  return (
    <section className="w-full bg-white px-4 pb-24 md:px-8 select-none">
      <style>{`
        @keyframes sec-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
        .sec-float { animation: sec-float 4.2s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .sec-float { animation: none; } }
      `}</style>

      <div className="mx-auto max-w-7xl">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mx-auto max-w-2xl text-center"
        >
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-indigo-500">Security architecture</p>
          <h2 className="mt-3 font-display text-4xl leading-[1.05] tracking-tight text-foreground md:text-5xl">
            Secure by <HeadingEnd shape="storm" face="googly" tilt={6}>Design</HeadingEnd>
          </h2>
          <p className="mt-4 text-base text-muted-foreground md:text-lg">
            Every run passes through six layers before a single credit moves.
          </p>
        </motion.div>

        {/* Desktop: labels alternate around the exploded stack */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="mt-10 hidden grid-cols-[1fr_minmax(0,520px)_1fr] lg:grid"
        >
          <div className="relative">
            {LAYERS.map((l, i) =>
              onRight(i) ? null : <Label key={l.title} i={i} layer={l} active={active} onEnter={setActive} />,
            )}
          </div>
          <Stack active={active} onEnter={setActive} />
          <div className="relative">
            {LAYERS.map((l, i) =>
              onRight(i) ? <Label key={l.title} i={i} layer={l} active={active} onEnter={setActive} /> : null,
            )}
          </div>
        </motion.div>

        {/* Mobile / tablet: stack, then the list */}
        <div className="mt-10 lg:hidden">
          <div className="mx-auto max-w-md">
            <Stack active={null} />
          </div>
          <ol className="mt-8 divide-y divide-neutral-200 border-y border-neutral-200">
            {LAYERS.map((l, i) => (
              <li key={l.title} className="flex gap-4 py-5">
                <span className="font-mono text-[11px] tracking-[0.16em] text-indigo-500">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h3 className="text-[15px] font-semibold text-foreground">{l.title}</h3>
                  <p className="text-sm text-neutral-500">{l.tagline}</p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{l.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
