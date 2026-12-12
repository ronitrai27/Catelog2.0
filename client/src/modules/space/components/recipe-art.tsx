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

  const cubeColors = [
    ["#ede9fe", "#c4b5fd", "#8b5cf6"],
    ["#ffffff", "#ddd6fe", "#a78bfa"],
    ["#c4b5fd", "#8b5cf6", "#6d28d9"],
  ];
  const cb = cube(BX - 0.65, 0.5, bh, 0.42);

  const topCenter = p(W / 2, D / 2, H);

  return (
    <svg viewBox="0 0 240 120" className="w-full h-full" aria-hidden>
      <defs>
        <linearGradient id="pl-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ddd6fe" />
        </linearGradient>
        <linearGradient id="pl-left" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ede9fe" />
          <stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
        <linearGradient id="pl-right" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#5b21b6" />
        </linearGradient>
        <linearGradient id="pl-hole" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2e1065" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id="pl-belt-side" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        <filter id="pl-blur" x="-30%" y="-60%" width="160%" height="220%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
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

      {/* shadow */}
      <ellipse cx="82" cy="78" rx="52" ry="14" fill="#7c3aed" opacity="0.22" filter="url(#pl-blur)" />

      {/* belt */}
      <polygon
        points={pts([p(W, by1, 0), p(BX, by1, 0), p(BX, by1, bh), p(W, by1, bh)])}
        fill="url(#pl-belt-side)"
        stroke={EDGE}
        strokeWidth="0.7"
        strokeLinejoin="round"
      />
      <polygon
        points={pts([p(BX, by0, 0), p(BX, by1, 0), p(BX, by1, bh), p(BX, by0, bh)])}
        fill="#5b21b6"
        stroke={EDGE}
        strokeWidth="0.7"
        strokeLinejoin="round"
      />
      <polygon points={pts(beltTop)} fill="#ede9fe" stroke={EDGE} strokeWidth="0.7" strokeLinejoin="round" />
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
              stroke="#c4b5fd"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ))}
        </g>
      </g>

      {/* machine */}
      <polygon
        points={pts([p(0, D, 0), p(W, D, 0), p(W, D, H), p(0, D, H)])}
        fill="url(#pl-left)"
        stroke={EDGE}
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <polygon
        points={pts([p(W, 0, 0), p(W, D, 0), p(W, D, H), p(W, 0, H)])}
        fill="url(#pl-right)"
        stroke={EDGE}
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <polygon
        points={pts([p(0, 0, H), p(W, 0, H), p(W, D, H), p(0, D, H)])}
        fill="url(#pl-top)"
        stroke={EDGE}
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      {/* intake opening */}
      <polygon points={pts(op)} fill="url(#pl-hole)" stroke="#ede9fe" strokeOpacity="0.55" strokeWidth="1" strokeLinejoin="round" />

      {/* status light on top, pulsing */}
      <ellipse cx={topCenter[0]} cy={topCenter[1]} rx="7" ry="3.5" fill="#8b5cf6" opacity="0.2" className="recipe-glow" />
      <ellipse cx={topCenter[0]} cy={topCenter[1]} rx="3.2" ry="1.7" fill="#6d28d9" />
      {/* vents on the left face */}
      {[0.75, 0.6, 0.45].map((z) => (
        <polyline
          key={z}
          points={pts([p(0.25, D, z), p(W - 0.25, D, z)])}
          stroke="#7c3aed"
          strokeOpacity="0.35"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      ))}

      {/* cubes riding the belt into the machine */}
      <g clipPath="url(#pl-cube-clip)">
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <g
              className="recipe-cube"
              style={{
                animationDelay: `${-i * 1.2}s`,
                ["--dx" as string]: `${dx.toFixed(1)}px`,
                ["--dy" as string]: `${dy.toFixed(1)}px`,
              }}
            >
              <polygon points={cb.left} fill={cubeColors[i][1]} stroke={EDGE} strokeWidth="0.7" strokeLinejoin="round" />
              <polygon points={cb.right} fill={cubeColors[i][2]} stroke={EDGE} strokeWidth="0.7" strokeLinejoin="round" />
              <polygon points={cb.top} fill={cubeColors[i][0]} stroke={EDGE} strokeWidth="0.7" strokeLinejoin="round" />
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}
