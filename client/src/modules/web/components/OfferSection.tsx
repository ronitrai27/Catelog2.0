"use client";

import { HeadingEnd } from "./HeadingMascot";
import type React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

/* ============================================================
   Isometric toolkit (same projection + palette as McpSection)
   ============================================================ */
type V3 = [number, number, number];
const COS = 0.866;
const INK = "#241f4a";
const VIO = { top: "#f5f3ff", left: "#7c6df2", right: "#c4b5fd" };
const DEEP = { top: "#a78bfa", left: "#5b4bd6", right: "#8b7cf6" };
const SOFT = { top: "#ffffff", left: "#c4b5fd", right: "#ede9fe" };
const AMBER = { top: "#fde68a", left: "#d97706", right: "#fbbf24" };

function iso(S: number, CX: number, CY: number) {
  const x = ([a, b]: V3) => CX + (a - b) * COS * S;
  const y = ([a, b, c]: V3) => CY + (a + b) * 0.5 * S - c * S;
  const pt = (v: V3) => `${x(v).toFixed(1)},${y(v).toFixed(1)}`;
  const poly = (vs: V3[]) => vs.map(pt).join(" ");
  const path = (vs: V3[]) => `M ${vs.map(pt).join(" L ")}`;
  return { S, x, y, pt, poly, path };
}
type Iso = ReturnType<typeof iso>;

type Faces = { top: string; left: string; right: string };

function Box({
  k,
  at: [x0, y0, z0],
  size: [w, d, h],
  c = VIO,
  glass = false,
}: {
  k: Iso;
  at: V3;
  size: V3;
  c?: Faces;
  glass?: boolean;
}) {
  const x1 = x0 + w;
  const y1 = y0 + d;
  const z1 = z0 + h;
  return (
    <g
      stroke={INK}
      strokeWidth={glass ? 0.9 : 1}
      strokeLinejoin="round"
      strokeDasharray={glass ? "4 3" : undefined}
      fillOpacity={glass ? 0.22 : 1}
    >
      <polygon
        points={k.poly([
          [x0, y1, z0],
          [x1, y1, z0],
          [x1, y1, z1],
          [x0, y1, z1],
        ])}
        fill={c.left}
      />
      <polygon
        points={k.poly([
          [x1, y0, z0],
          [x1, y1, z0],
          [x1, y1, z1],
          [x1, y0, z1],
        ])}
        fill={c.right}
      />
      <polygon
        points={k.poly([
          [x0, y0, z1],
          [x1, y0, z1],
          [x1, y1, z1],
          [x0, y1, z1],
        ])}
        fill={c.top}
      />
    </g>
  );
}

function Shadow({
  k,
  at: [x0, y0],
  size: [w, d],
}: {
  k: Iso;
  at: V3;
  size: V3;
}) {
  const o = 0.45;
  return (
    <polygon
      points={k.poly([
        [x0 + o, y0 + o, 0],
        [x0 + w + o * 1.6, y0 + o, 0],
        [x0 + w + o * 1.6, y0 + d + o * 1.6, 0],
        [x0 + o, y0 + d + o * 1.6, 0],
      ])}
      fill="#1b1740"
      opacity="0.1"
    />
  );
}

/** An image laid flat on a top face, centred on c, s units wide. */
function TopImg({ k, c, s, href }: { k: Iso; c: V3; s: number; href: string }) {
  return (
    <g
      transform={`matrix(${COS * k.S} ${0.5 * k.S} ${-COS * k.S} ${0.5 * k.S} ${k.x(c)} ${k.y(c)})`}
    >
      <image
        href={href}
        x={-s / 2}
        y={-s / 2}
        width={s}
        height={s}
        style={href === "/openai.svg" ? { filter: "invert(1)" } : undefined}
      />
    </g>
  );
}

/** A flat logo tile resting on the ground (or on z). */
function Tile({
  k,
  cx,
  cy,
  z = 0,
  href,
  s = 1.5,
}: {
  k: Iso;
  cx: number;
  cy: number;
  z?: number;
  href: string;
  s?: number;
}) {
  const h = 0.32;
  return (
    <g>
      <Shadow k={k} at={[cx - s / 2, cy - s / 2, 0]} size={[s, s, 0]} />
      <Box
        k={k}
        at={[cx - s / 2, cy - s / 2, z]}
        size={[s, s, h]}
        c={{ top: "#fbfaff", left: VIO.left, right: VIO.right }}
      />
      <TopImg k={k} c={[cx, cy, z + h]} s={s * 0.55} href={href} />
    </g>
  );
}

function Coin({
  k,
  c: [cx, cy, z],
  r,
  t = 0.16,
}: {
  k: Iso;
  c: V3;
  r: number;
  t?: number;
}) {
  const rx = r * k.S * 1.2247;
  const ry = r * k.S * 0.7071;
  const X = k.x([cx, cy, z]);
  const yb = k.y([cx, cy, z]);
  const yt = k.y([cx, cy, z + t]);
  return (
    <g stroke={INK} strokeWidth="1">
      <path
        d={`M ${X - rx} ${yt} L ${X - rx} ${yb} A ${rx} ${ry} 0 0 0 ${X + rx} ${yb} L ${X + rx} ${yt}`}
        fill="#d97706"
      />
      <ellipse cx={X} cy={yt} rx={rx} ry={ry} fill="#fbbf24" />
      <ellipse
        cx={X}
        cy={yt}
        rx={rx * 0.62}
        ry={ry * 0.62}
        fill="none"
        stroke="#b45309"
        strokeOpacity="0.5"
      />
    </g>
  );
}

/** Shared stage: fading isometric grid + blueprint crosses. */
function Stage({
  id,
  children,
  label,
}: {
  id: string;
  children: React.ReactNode;
  label: string;
}) {
  return (
    <svg
      viewBox="0 0 520 380"
      className="h-auto w-full max-w-[34rem]"
      role="img"
      aria-label={label}
    >
      <defs>
        <pattern
          id={`${id}-g`}
          width="58.9"
          height="34"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 17 L29.45 0 L58.9 17 L29.45 34 Z"
            fill="none"
            stroke="#8b7cf6"
            strokeOpacity="0.13"
          />
        </pattern>
        <radialGradient id={`${id}-f`} cx="50%" cy="56%" r="52%">
          <stop offset="45%" stopColor="#fff" />
          <stop offset="100%" stopColor="#000" />
        </radialGradient>
        <mask
          id={`${id}-m`}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="520"
          height="380"
        >
          <rect width="520" height="380" fill={`url(#${id}-f)`} />
        </mask>
      </defs>
      <rect
        width="520"
        height="380"
        fill={`url(#${id}-g)`}
        mask={`url(#${id}-m)`}
      />
      {[
        [38, 40],
        [480, 60],
        [470, 330],
        [56, 318],
      ].map(([x, y]) => (
        <g
          key={`${x}-${y}`}
          stroke="#a3a3a3"
          strokeWidth="1"
          strokeLinecap="round"
        >
          <path
            d={`M ${x - 4} ${y - 4} L ${x + 4} ${y + 4} M ${x + 4} ${y - 4} L ${x - 4} ${y + 4}`}
          />
        </g>
      ))}
      {children}
    </svg>
  );
}

function Flow({ d, i = 0 }: { d: string; i?: number }) {
  return (
    <g>
      <path
        d={d}
        fill="none"
        stroke="#8b7cf6"
        strokeOpacity="0.4"
        strokeWidth="1.2"
      />
      <path
        d={d}
        fill="none"
        stroke="#6d5ef0"
        strokeWidth="1.3"
        className="ofr-dash"
        style={{ animationDelay: `${i * 0.2}s` }}
      />
      <circle r="3.4" fill="#6d5ef0" stroke="#fff" strokeWidth="1.4">
        <animateMotion
          dur="3s"
          begin={`${i * 0.6}s`}
          repeatCount="indefinite"
          path={d}
        />
      </circle>
    </g>
  );
}

/* ============================================================
   01 · SDK agents — an agent core sealed in a glass SDK shell
   ============================================================ */
function SdkVisual() {
  const k = iso(30, 260, 175);
  const tiles: { x: number; y: number; s: string }[] = [
    { x: -2.6, y: -2.6, s: "/langgraph.svg" },
    { x: 2.6, y: -2.6, s: "/openai.svg" },
    { x: -2.6, y: 2.6, s: "/crewai.svg" },
  ];
  const front = { x: 2.6, y: 2.6, s: "/llamaindex.svg" };
  const lineTo = (t: { x: number; y: number }) =>
    k.path([
      [t.x, t.y, 0.42],
      [Math.sign(t.x) * 1.4, Math.sign(t.y) * 1.4, 0.42],
    ]);
  return (
    <Stage id="ofr1" label="Agent wrapped by the Catelog SDK">
      <Shadow k={k} at={[-3.6, -3.6, 0]} size={[7.2, 7.2, 0]} />
      <Box k={k} at={[-3.6, -3.6, 0]} size={[7.2, 7.2, 0.4]} c={SOFT} />
      {[...tiles, front].map((t, i) => (
        <Flow key={t.s} d={lineTo(t)} i={i} />
      ))}
      {tiles.map((t) => (
        <Tile key={t.s} k={k} cx={t.x} cy={t.y} z={0.4} href={t.s} s={1.3} />
      ))}
      <Box k={k} at={[-0.75, -0.75, 0.4]} size={[1.5, 1.5, 1.5]} c={DEEP} />
      <TopImg k={k} c={[0, 0, 1.9]} s={0.9} href="/logo.svg" />
      <Box k={k} at={[-1.4, -1.4, 0.4]} size={[2.8, 2.8, 2.7]} c={VIO} glass />
      <g className="ofr-bob">
        <Box k={k} at={[-1.0, -1.0, 3.6]} size={[2, 2, 0.22]} c={SOFT} />
        <Box
          k={k}
          at={[-0.7, -0.7, 4.05]}
          size={[1.4, 1.4, 0.22]}
          c={{ top: "#ede9fe", left: VIO.left, right: VIO.right }}
        />
      </g>
      <Tile k={k} cx={front.x} cy={front.y} z={0.4} href={front.s} s={1.3} />
    </Stage>
  );
}

/* ============================================================
   02 · No-code — a workflow conveyor that drops coins (base fee)
   ============================================================ */
function NoCodeVisual() {
  const k = iso(30, 245, 170);
  const nodes = [
    { x: -4.0, s: "/n8n-color.svg" },
    { x: -1.2, s: "/zapier-color.svg" },
    { x: 1.6, s: "/dify-color.png" },
  ];
  const w = 1.7;
  const y0 = -1.4;
  const rail = k.path([
    [-3.15, y0 + w / 2, 1.0],
    [2.45, y0 + w / 2, 1.0],
    [2.45, 1.9, 0.9],
  ]);
  return (
    <Stage id="ofr2" label="No-code workflows earning a base fee">
      <Box k={k} at={[-4.6, -2.0, 0]} size={[7.8, 2.9, 0.16]} c={SOFT} />
      {nodes.map((n, i) => (
        <g key={n.s}>
          <Shadow k={k} at={[n.x, y0, 0]} size={[w, w, 0]} />
          <Box
            k={k}
            at={[n.x, y0, 0.16]}
            size={[w, w, 0.9]}
            c={i === 1 ? DEEP : VIO}
          />
          <Box
            k={k}
            at={[n.x + 0.25, y0 + 0.25, 1.06]}
            size={[w - 0.5, w - 0.5, 0.14]}
            c={{ top: "#fbfaff", left: VIO.left, right: VIO.right }}
          />
          <TopImg k={k} c={[n.x + w / 2, y0 + w / 2, 1.2]} s={0.8} href={n.s} />
          {i < nodes.length - 1 && (
            <Box
              k={k}
              at={[n.x + w, y0 + w / 2 - 0.2, 0.45]}
              size={[2.8 - w, 0.4, 0.3]}
              c={AMBER}
            />
          )}
        </g>
      ))}
      <path d={rail} fill="none" stroke="none" />
      <circle r="4" fill="#f59e0b" stroke="#fff" strokeWidth="1.4">
        <animateMotion dur="3.4s" repeatCount="indefinite" path={rail} />
      </circle>
      {/* coin stacks: the base fee you set */}
      {[0, 1, 2, 3].map((i) => (
        <Coin key={`a${i}`} k={k} c={[0.2, 2.4, i * 0.2]} r={0.62} />
      ))}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Coin key={`b${i}`} k={k} c={[2.1, 2.3, i * 0.2]} r={0.62} />
      ))}
      <g className="ofr-bob">
        <Coin k={k} c={[2.1, 2.3, 2.0]} r={0.62} />
      </g>
    </Stage>
  );
}

/* ============================================================
   03 · Open source — an exploded server tower + loose packages
   ============================================================ */
function OssVisual() {
  const k = iso(30, 250, 178);
  const s = 2.4;
  const at = -1.2;
  const leds = (z: number) =>
    [0, 1, 2].map((i) => (
      <circle
        key={i}
        cx={k.x([at + 0.4 + i * 0.35, at + s, z])}
        cy={k.y([at + 0.4 + i * 0.35, at + s, z])}
        r="2.6"
        fill={i === 0 ? "#22c55e" : i === 1 ? "#f59e0b" : "#ede9fe"}
        stroke={INK}
        strokeWidth="0.8"
      />
    ));
  const vents = (z: number) =>
    [0, 1, 2, 3].map((i) => (
      <path
        key={i}
        d={k.path([
          [at + s, at + 0.5 + i * 0.35, z + 0.18],
          [at + s, at + 0.5 + i * 0.35, z + 0.52],
        ])}
        stroke={INK}
        strokeOpacity="0.45"
        strokeWidth="1"
      />
    ));
  const pkgs: V3[] = [
    [2.0, -0.4, 0],
    [2.3, 1.0, 0],
    [2.0, -0.4, 0.75],
    [0.8, 2.2, 0],
  ];
  return (
    <Stage id="ofr3" label="Self-hosted open-source agents">
      <Shadow k={k} at={[at, at, 0]} size={[s, s, 0]} />
      {[0, 0.95, 1.9].map((z) => (
        <g key={z}>
          <Box
            k={k}
            at={[at, at, z]}
            size={[s, s, 0.7]}
            c={z === 0.95 ? DEEP : VIO}
          />
          {leds(z + 0.35)}
          {vents(z)}
        </g>
      ))}
      <g className="ofr-bob">
        <Box
          k={k}
          at={[at - 0.15, at - 0.15, 3.3]}
          size={[s + 0.3, s + 0.3, 0.26]}
          c={SOFT}
        />
      </g>
      {pkgs.map((p) => (
        <g key={p.join()}>
          {p[2] === 0 && <Shadow k={k} at={p} size={[0.7, 0.7, 0]} />}
          <Box k={k} at={p} size={[0.7, 0.7, 0.7]} c={AMBER} />
          <path
            d={k.path([
              [p[0], p[1] + 0.35, p[2] + 0.7],
              [p[0] + 0.7, p[1] + 0.35, p[2] + 0.7],
            ])}
            stroke={INK}
            strokeOpacity="0.5"
          />
        </g>
      ))}
    </Stage>
  );
}

/* ============================================================
   04 · Skills — a city of skill pillars, one trending crystal
   ============================================================ */
function SkillsVisual() {
  const k = iso(26, 260, 200);
  const n = 6;
  const cells: { i: number; j: number; h: number; hot: boolean }[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const h = 0.35 + ((i * 7 + j * 13 + i * j) % 9) * 0.28;
      const hot =
        (i === 2 && j === 3) || (i === 4 && j === 1) || (i === 1 && j === 1);
      cells.push({ i, j, h: i === 3 && j === 3 ? 3.4 : h, hot });
    }
  cells.sort((a, b) => a.i + a.j - (b.i + b.j));
  const o = -n / 2;
  const peak: V3 = [o + 3 + 0.4, o + 3 + 0.4, 4.6];
  const [cx, cy, cz] = peak;
  const r = 0.5;
  const T: V3 = [cx, cy, cz + 0.75];
  const B: V3 = [cx, cy, cz - 0.75];
  const Ex: V3 = [cx + r, cy, cz];
  const Wx: V3 = [cx - r, cy, cz];
  const Sy: V3 = [cx, cy + r, cz];
  const Ny: V3 = [cx, cy - r, cz];
  return (
    <Stage id="ofr4" label="Thousands of agent skills">
      <Box
        k={k}
        at={[o - 0.4, o - 0.4, 0]}
        size={[n + 0.6, n + 0.6, 0.18]}
        c={SOFT}
      />
      {cells.map(({ i, j, h, hot }) => {
        const tall = i === 3 && j === 3;
        return (
          <Box
            key={`${i}-${j}`}
            k={k}
            at={[o + i, o + j, 0.18]}
            size={[0.8, 0.8, h]}
            c={tall ? DEEP : hot ? AMBER : (i + j) % 3 === 0 ? VIO : SOFT}
          />
        );
      })}
      <g
        className="ofr-bob"
        stroke={INK}
        strokeWidth="1"
        strokeLinejoin="round"
      >
        <polygon points={k.poly([B, Ex, Sy])} fill="#d97706" />
        <polygon points={k.poly([T, Ex, Ny])} fill="#fbbf24" />
        <polygon points={k.poly([T, Wx, Sy])} fill="#fcd34d" />
        <polygon points={k.poly([T, Ex, Sy])} fill="#fde68a" />
      </g>
    </Stage>
  );
}

/* ============================================================
   05 · AI assistants — a plug descending into the Catelog socket
   ============================================================ */
function PlugVisual() {
  const k = iso(29, 255, 185);
  const tiles = [
    { x: -3.9, y: -0.2, s: "/claude-color.svg" },
    { x: -0.2, y: -3.9, s: "/codex-color.svg" },
  ];
  const front = [
    { x: 3.2, y: 0.4, s: "/claudecode-color.svg" },
    { x: 0.4, y: 3.2, s: "/hermesagent.svg" },
  ];
  const wire = (t: { x: number; y: number }) =>
    k.path(
      Math.abs(t.x) > Math.abs(t.y)
        ? [
            [t.x, t.y, 0.02],
            [Math.sign(t.x) * 1.7, t.y, 0.02],
          ]
        : [
            [t.x, t.y, 0.02],
            [t.x, Math.sign(t.y) * 1.7, 0.02],
          ],
    );
  const top = 1.3;
  const cableStart: V3 = [0, 0, 4.15];
  const cs = [k.x(cableStart), k.y(cableStart)];
  return (
    <Stage id="ofr5" label="Plug Catelog into your AI assistant over MCP">
      {[...tiles, ...front].map((t, i) => (
        <Flow key={t.s} d={wire(t)} i={i} />
      ))}
      {tiles.map((t) => (
        <Tile key={t.s} k={k} cx={t.x} cy={t.y} href={t.s} s={1.3} />
      ))}
      <Shadow k={k} at={[-1.7, -1.7, 0]} size={[3.4, 3.4, 0]} />
      <Box k={k} at={[-1.7, -1.7, 0]} size={[3.4, 3.4, top]} c={VIO} />
      {/* port */}
      <polygon
        points={k.poly([
          [-0.75, -0.75, top],
          [0.75, -0.75, top],
          [0.75, 0.75, top],
          [-0.75, 0.75, top],
        ])}
        fill="#2a2560"
        stroke={INK}
      />
      {[-0.3, 0.3].map((x) => (
        <polygon
          key={x}
          points={k.poly([
            [x - 0.08, -0.25, top],
            [x + 0.08, -0.25, top],
            [x + 0.08, 0.25, top],
            [x - 0.08, 0.25, top],
          ])}
          fill="#0e0b24"
        />
      ))}
      <g className="ofr-plug">
        {[-0.3, 0.3].map((x) => (
          <Box
            key={x}
            k={k}
            at={[x - 0.08, -0.08, 2.15]}
            size={[0.16, 0.16, 0.6]}
            c={AMBER}
          />
        ))}
        <Box k={k} at={[-0.7, -0.7, 2.75]} size={[1.4, 1.4, 1.2]} c={DEEP} />
        <Box k={k} at={[-0.3, -0.3, 3.95]} size={[0.6, 0.6, 0.2]} c={SOFT} />
        <path
          d={`M ${cs[0]} ${cs[1]} C ${cs[0]} ${cs[1] - 60}, ${cs[0] + 120} ${cs[1] - 30}, ${cs[0] + 190} ${cs[1] - 95}`}
          fill="none"
          stroke={INK}
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d={`M ${cs[0]} ${cs[1]} C ${cs[0]} ${cs[1] - 60}, ${cs[0] + 120} ${cs[1] - 30}, ${cs[0] + 190} ${cs[1] - 95}`}
          fill="none"
          stroke="#8b7cf6"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </g>
      {front.map((t) => (
        <Tile key={t.s} k={k} cx={t.x} cy={t.y} href={t.s} s={1.3} />
      ))}
    </Stage>
  );
}

/* ============================================================
   Content
   ============================================================ */
type Row = {
  n: string;
  eyebrow: string;
  title: string;
  text: string;
  logos: { src: string; name: string }[];
  actions: { label: string; href: string; primary?: boolean }[];
  visual: React.ReactNode;
};

const ROWS: Row[] = [
  {
    n: "01",
    eyebrow: "SDK-Supported Agents",
    title: "Bring your code-built agents to Catelog.",
    text: "Already building with LangGraph, OpenAI, or other supported frameworks? Wrap your agents with the Catelog SDK and publish them to the ecosystem. Let others discover and use your agents, or pick up ready-to-use agents built by the community.",
    logos: [
      { src: "/langgraph.svg", name: "LangGraph" },
      { src: "/openai.svg", name: "OpenAI" },
      { src: "/crewai.svg", name: "CrewAI" },
      { src: "/gemini-color.svg", name: "Google ADK" },
      { src: "/mastra.svg", name: "Mastra" },
      { src: "/llamaindex.svg", name: "LlamaIndex" },
    ],
    actions: [
      {
        label: "Explore SDK agents",
        href: "/space/marketplace",
        primary: true,
      },
      { label: "Publish an agent", href: "/space/creator" },
    ],
    visual: <SdkVisual />,
  },
  {
    n: "02",
    eyebrow: "No-Code Automations",
    title: "Turn your automations into something others can use.",
    text: "Bring workflows built with n8n, Zapier, Dify, and other automation platforms to Catelog. Set your own base fee, publish your workflows, and let users put your automations to work without building them from scratch.",
    logos: [
      { src: "/n8n-color.svg", name: "n8n" },
      { src: "/zapier-color.svg", name: "Zapier" },
      { src: "/dify-color.png", name: "Dify" },
      { src: "/make-color.svg", name: "Make" },
      { src: "/langflow.png", name: "Langflow" },
      { src: "/flowise-seeklogo.svg", name: "Flowise" },
    ],
    actions: [
      {
        label: "Explore automations",
        href: "/space/marketplace",
        primary: true,
      },
      { label: "Publish a workflow", href: "/space/creator" },
    ],
    visual: <NoCodeVisual />,
  },
  {
    n: "03",
    eyebrow: "Open-Source & Self-Hosted",
    title: "Discover open-source agents. Run them your way.",
    text: "Explore hundreds of free, community-built agents for different use cases. Browse their capabilities, visit their GitHub repositories, and follow setup instructions to run them on your own machine or infrastructure.",
    logos: [],
    actions: [
      {
        label: "Explore open-source agents",
        href: "/space/marketplace",
        primary: true,
      },
    ],
    visual: <OssVisual />,
  },
  {
    n: "04",
    eyebrow: "Agent Skills",
    title: "Give your agents the skills to do more.",
    text: "Discover thousands of trending skills across categories and use cases. Browse popular capabilities, find new ways to extend your agents, and choose the skills that fit your workflow.",
    logos: [],
    actions: [
      {
        label: "Explore agent skills",
        href: "/space/marketplace",
        primary: true,
      },
    ],
    visual: <SkillsVisual />,
  },
  {
    n: "05",
    eyebrow: "AI Assistant Integrations",
    title: "Take Catelog wherever you work.",
    text: "Connect Catelog directly to the AI assistants you already use. Plug into Claude, Claude Code, Codex, Hermes, and more through MCP, and discover and run agents right from your existing workflow.",
    logos: [
      { src: "/claude-color.svg", name: "Claude" },
      { src: "/claudecode-color.svg", name: "Claude Code" },
      { src: "/codex-color.svg", name: "Codex" },
      { src: "/hermesagent.svg", name: "Hermes" },
      { src: "/cursor.svg", name: "Cursor" },
    ],
    actions: [
      { label: "See MCP connection", href: "/space/connect", primary: true },
    ],
    visual: <PlugVisual />,
  },
];

/* ============================================================
   Section
   ============================================================ */
function Corner({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={`absolute size-2 border border-neutral-300 bg-white ${className}`}
    />
  );
}

export default function OfferSection() {
  return (
    <section className="w-full bg-white px-4 pb-24 md:px-8 select-none">
      <style>{`
        @keyframes ofr-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }
        @keyframes ofr-plug { 0%,100% { transform: translateY(-10px); } 50% { transform: translateY(4px); } }
        @keyframes ofr-dash { to { stroke-dashoffset: -24; } }
        .ofr-bob { animation: ofr-bob 3.4s ease-in-out infinite; }
        .ofr-plug { animation: ofr-plug 3.8s ease-in-out infinite; }
        .ofr-dash { stroke-dasharray: 5 7; animation: ofr-dash 1.2s linear infinite; }
        @media (prefers-reduced-motion: reduce) { .ofr-bob, .ofr-plug, .ofr-dash { animation: none; } }
      `}</style>

      <div className="mx-auto max-w-7xl">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="max-w-3xl"
        >
          <h2 className="mt-3 font-display text-4xl leading-[1.05] tracking-tight text-foreground md:text-5xl">
            See What Catelog Has to{" "}
            <HeadingEnd shape="cloud" face="squint" tilt={-5}>
              Offer
            </HeadingEnd>
          </h2>
          <p className="mt-4 text-base text-muted-foreground md:text-lg">
            Whether you build agents with code, ship no-code automations,
            explore open-source projects, discover new skills, or work through
            AI assistants, Catelog brings it all together.
          </p>
        </motion.div>

        {/* Double border frame */}
        <div className="relative mt-12 border border-neutral-300 p-2 md:p-3">
          <Corner className="-left-1 -top-1" />
          <Corner className="-right-1 -top-1" />
          <Corner className="-bottom-1 -left-1" />
          <Corner className="-bottom-1 -right-1" />

          <div className="divide-y divide-neutral-300 border border-neutral-300 bg-white">
            {ROWS.map((r, i) => {
              const visualLeft = i % 2 === 1;
              return (
                <motion.div
                  key={r.n}
                  initial={{ opacity: 0, y: 28 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-80px" }}
                  transition={{ duration: 0.6, ease: "easeOut" }}
                  className="grid md:grid-cols-2"
                >
                  {/* text */}
                  <div
                    className={`flex flex-col justify-center p-7 md:p-10 lg:p-14 ${visualLeft ? "md:order-2 md:border-l md:border-black/[0.08]" : "md:border-r md:border-black/[0.08]"}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-6 items-center rounded-sm border border-black/[0.1] bg-neutral-50 px-1.5 font-mono text-[11px] font-medium text-neutral-500">
                        {r.n}
                      </span>
                      <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-500">
                        {r.eyebrow}
                      </span>
                    </div>
                    <h3 className="mt-5 font-display text-2xl leading-[1.15] tracking-tight text-foreground md:text-[2rem]">
                      {r.title}
                    </h3>
                    <p className="mt-4 max-w-lg text-sm leading-relaxed text-muted-foreground md:text-[15px]">
                      {r.text}
                    </p>

                    {r.logos.length > 0 && (
                      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
                        {r.logos.map((l) => (
                          // biome-ignore lint/performance/noImgElement: tiny static logos
                          <img
                            key={l.name}
                            src={l.src}
                            alt={l.name}
                            title={l.name}
                            className={`size-7 object-contain ${l.src === "/openai.svg" ? "invert" : ""}`}
                            draggable={false}
                          />
                        ))}
                        <span className="text-sm font-medium text-neutral-500">
                          + more
                        </span>
                      </div>
                    )}

                    <div className="mt-8 flex flex-wrap items-center gap-2.5">
                      {r.actions.map((a) => (
                        <Link
                          key={a.label}
                          href={a.href}
                          className={
                            a.primary
                              ? "group inline-flex h-9 items-center gap-1.5 rounded-md bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
                              : "inline-flex h-9 items-center rounded-md border border-black/[0.12] bg-white px-4 text-sm font-medium text-foreground transition-colors hover:bg-neutral-50"
                          }
                        >
                          {a.label}
                          {a.primary && (
                            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                          )}
                        </Link>
                      ))}
                    </div>
                  </div>

                  {/* visual */}
                  <div
                    className={`flex items-center justify-center bg-neutral-50/70 px-4 py-8 max-md:border-t max-md:border-black/[0.08] md:px-8 md:py-10 ${visualLeft ? "md:order-1" : ""}`}
                  >
                    {r.visual}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
