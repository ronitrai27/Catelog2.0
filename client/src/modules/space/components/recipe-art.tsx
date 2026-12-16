import React from "react";

/* Isometric helpers: x → right-down, y → left-down, z → up */
const C = 0.866;
const mk =
  (s: number, ox: number, oy: number) =>
  (x: number, y: number, z: number): [number, number] => [
    ox + (x - y) * C * s,
    oy + (x + y) * 0.5 * s - z * s,
  ];
const pts = (a: [number, number][]) =>
  a.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

const ACCENT = "#6d5ef0";
const ACCENT_SOFT = "#c4b5fd";
const EDGE = "rgba(91,33,182,0.45)";

/* ───────────────────────── Skills: storage box with folders ───────────────────────── */
export function SkillsArt() {
  const s = 30;
  const p = mk(s, 111, 58);
  const W = 2.0;
  const D = 1.3;
  const H = 0.8;

  const cards = [
    { y: 0.35, x0: 0.25, top: H + 0.35, fill: "#c4b5fd", delay: 0.4 },
    { y: 0.65, x0: 0.5, top: H + 0.6, fill: "#ffffff", delay: 0 },
    { y: 0.95, x0: 0.3, top: H + 0.3, fill: "#ede9fe", delay: 0.8 },
  ];

  const card = (y: number, x0: number, top: number) => {
    const x1 = x0 + 1.25;
    const zb = 0.1;
    return pts([
      p(x0, y, zb),
      p(x0, y, top),
      p(x0 + 0.3, y, top),
      p(x0 + 0.4, y, top + 0.14),
      p(x0 + 0.75, y, top + 0.14),
      p(x0 + 0.85, y, top),
      p(x1, y, top),
      p(x1, y, zb),
    ]);
  };

  const sparkle = (cx: number, cy: number, r: number) =>
    `M${cx} ${cy - r}Q${cx} ${cy} ${cx + r} ${cy}Q${cx} ${cy} ${cx} ${cy + r}Q${cx} ${cy} ${cx - r} ${cy}Q${cx} ${cy} ${cx} ${cy - r}Z`;

  return (
    <svg viewBox="0 0 240 120" className="w-full h-full" aria-hidden>
      <defs>
        <linearGradient id="sk-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f5f3ff" />
          <stop offset="1" stopColor="#c4b5fd" />
        </linearGradient>
        <linearGradient id="sk-side" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id="sk-in1" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#5b21b6" />
        </linearGradient>
        <linearGradient id="sk-in2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6d28d9" />
          <stop offset="1" stopColor="#3b0f85" />
        </linearGradient>
        <filter id="sk-blur" x="-30%" y="-60%" width="160%" height="220%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>

      {/* soft ground shadow */}
      <ellipse
        cx="122"
        cy="88"
        rx="64"
        ry="22"
        fill="#7c3aed"
        opacity="0.22"
        filter="url(#sk-blur)"
        className="recipe-shadow"
      />

      {/* inner back walls */}
      <polygon points={pts([p(0, 0, 0), p(W, 0, 0), p(W, 0, H), p(0, 0, H)])} fill="url(#sk-in1)" />
      <polygon points={pts([p(0, 0, 0), p(0, D, 0), p(0, D, H), p(0, 0, H)])} fill="url(#sk-in2)" />

      {/* folders bobbing up and down */}
      {cards.map((c, i) => (
        <g key={i}>
          <g className="recipe-folder" style={{ animationDelay: `${c.delay}s` }}>
            <polygon
              points={card(c.y, c.x0, c.top)}
              fill={c.fill}
              stroke="#7c3aed"
              strokeOpacity="0.6"
              strokeWidth="1"
              strokeLinejoin="round"
            />
            <polyline
              points={pts([p(c.x0 + 0.15, c.y, c.top - 0.2), p(c.x0 + 0.85, c.y, c.top - 0.2)])}
              stroke="#8b5cf6"
              strokeOpacity="0.55"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <polyline
              points={pts([p(c.x0 + 0.15, c.y, c.top - 0.34), p(c.x0 + 0.6, c.y, c.top - 0.34)])}
              stroke="#8b5cf6"
              strokeOpacity="0.35"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </g>
        </g>
      ))}

      {/* front-left face */}
      <polygon
        points={pts([p(0, D, 0), p(W, D, 0), p(W, D, H), p(0, D, H)])}
        fill="url(#sk-front)"
        stroke={EDGE}
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      {/* handle slot */}
      <polygon
        points={pts([p(0.65, D, 0.3), p(1.35, D, 0.3), p(1.35, D, 0.5), p(0.65, D, 0.5)])}
        fill="#5b21b6"
        opacity="0.85"
      />
      {/* front-right face */}
      <polygon
        points={pts([p(W, 0, 0), p(W, D, 0), p(W, D, H), p(W, 0, H)])}
        fill="url(#sk-side)"
        stroke={EDGE}
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      {/* rim highlight */}
      <polyline
        points={pts([p(0, D, H), p(W, D, H), p(W, 0, H)])}
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.9"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* twinkling sparkles */}
      {[
        { cx: 176, cy: 28, r: 6, d: 0 },
        { cx: 62, cy: 36, r: 4, d: 0.7 },
        { cx: 190, cy: 62, r: 3, d: 1.3 },
      ].map((sp, i) => (
        <path
          key={i}
          d={sparkle(sp.cx, sp.cy, sp.r)}
          fill="#a78bfa"
          className="recipe-twinkle"
          style={{ animationDelay: `${sp.d}s` }}
        />
      ))}
    </svg>
  );
}

/* ───────────────────────── Pipeline: machine + conveyor ───────────────────────── */
export function PipelineArt() {
  const s = 32;
  const p = mk(s, 87, 42);
  const W = 1.3;
  const D = 1.3;
  const H = 1.05;
  const BX = 3.5; // belt end
  const by0 = 0.35;
  const by1 = 1.0;
  const bh = 0.14;

  // opening in the machine's front-right face
  const op = [p(W, 0.4, 0.14), p(W, 0.95, 0.14), p(W, 0.95, 0.64), p(W, 0.4, 0.64)];

  const silhouette = [p(0, 0, H), p(W, 0, H), p(W, 0, 0), p(W, D, 0), p(0, D, 0), p(0, D, H)];

  const beltTop = [p(W, by0, bh), p(BX, by0, bh), p(BX, by1, bh), p(W, by1, bh)];

  // travel vector of the cubes (along -x)
  const travel = 2.2;
  const dx = -travel * C * s;
  const dy = -travel * 0.5 * s;
  const stripeStep = 0.5;

  const cube = (x: number, y: number, z: number, size: number) => ({
    top: pts([p(x, y, z + size), p(x + size, y, z + size), p(x + size, y + size, z + size), p(x, y + size, z + size)]),
    left: pts([p(x, y + size, z), p(x + size, y + size, z), p(x + size, y + size, z + size), p(x, y + size, z + size)]),
    right: pts([p(x + size, y, z), p(x + size, y + size, z), p(x + size, y + size, z + size), p(x + size, y, z + size)]),
  });

  const cb = cube(BX - 0.65, 0.5, bh, 0.42);

  const wall = "fill-white dark:fill-neutral-900 stroke-neutral-200 dark:stroke-neutral-700";
  const shade = "fill-neutral-100 dark:fill-neutral-800 stroke-neutral-200 dark:stroke-neutral-700";
  const face = (points: string, className: string) => (
    <polygon points={points} className={className} strokeWidth="1" strokeLinejoin="round" />
  );

  return (
    <svg viewBox="0 0 240 120" className="w-full h-full" aria-hidden>
      <defs>
        <clipPath id="pl-belt-clip">
          <polygon points={pts(beltTop)} />
        </clipPath>
        {/* cubes show everywhere except over the machine body, plus through the opening */}
        <clipPath id="pl-cube-clip">
          <path
            clipRule="evenodd"
            d={`M0 0H240V120H0Z M${silhouette.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`}
          />
          <polygon points={pts(op)} />
        </clipPath>
      </defs>

      {/* belt */}
      {face(pts([p(W, by1, 0), p(BX, by1, 0), p(BX, by1, bh), p(W, by1, bh)]), shade)}
      {face(pts([p(BX, by0, 0), p(BX, by1, 0), p(BX, by1, bh), p(BX, by0, bh)]), shade)}
      {face(pts(beltTop), wall)}
      {/* moving belt stripes */}
      <g clipPath="url(#pl-belt-clip)">
        <g
          className="recipe-belt"
          style={{ ["--bx" as string]: `${stripeStep * C * s}px`, ["--by" as string]: `${stripeStep * 0.5 * s}px` }}
        >
          {Array.from({ length: 9 }, (_, i) => W - 0.5 + i * stripeStep).map((x) => (
            <polyline
              key={x}
              points={pts([p(x, by0, bh), p(x, by1, bh)])}
              className="stroke-neutral-200 dark:stroke-neutral-700"
              strokeWidth="1.5"
            />
          ))}
        </g>
      </g>

      {/* machine */}
      {face(pts([p(0, D, 0), p(W, D, 0), p(W, D, H), p(0, D, H)]), wall)}
      {face(pts([p(W, 0, 0), p(W, D, 0), p(W, D, H), p(W, 0, H)]), shade)}
      {face(pts([p(0, 0, H), p(W, 0, H), p(W, D, H), p(0, D, H)]), wall)}
      {/* intake opening */}
      {face(pts(op), "fill-neutral-200 dark:fill-neutral-950 stroke-neutral-200 dark:stroke-neutral-700")}

      {/* status light on top */}
      <ellipse cx={p(W / 2, D / 2, H)[0]} cy={p(W / 2, D / 2, H)[1]} rx="4.6" ry="2.6" fill={ACCENT} />
      {/* label lines on the left face */}
      {[0.75, 0.58, 0.41].map((z, i) => (
        <polyline
          key={z}
          points={pts([p(0.25, D, z), p(W - [0.25, 0.45, 0.7][i], D, z)])}
          className={i ? "stroke-neutral-200 dark:stroke-neutral-700" : undefined}
          stroke={i ? undefined : ACCENT_SOFT}
          strokeWidth="3"
          strokeLinecap="round"
        />
      ))}

      {/* cubes riding the belt into the machine */}
      <g clipPath="url(#pl-cube-clip)">
        {[0, 1, 2].map((i) => (
          <g
            key={i}
            className="recipe-cube"
            style={{
              animationDelay: `${-i * 1.2}s`,
              ["--dx" as string]: `${dx.toFixed(1)}px`,
              ["--dy" as string]: `${dy.toFixed(1)}px`,
            }}
          >
            <polygon points={cb.left} fill={ACCENT_SOFT} />
            <polygon points={cb.right} fill={ACCENT} />
            <polygon points={cb.top} fill="#ddd6fe" />
          </g>
        ))}
      </g>
    </svg>
  );
}
