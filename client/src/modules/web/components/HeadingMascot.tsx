"use client";

import React, { useEffect, useState } from "react";
import { Mascot, type MascotConfig } from "@/modules/space/components/mascot";

type Props = Partial<MascotConfig> & {
  /** Any CSS length; defaults to just under the cap height so it sits on the line. */
  size?: string;
  /** Tilt in degrees, for a playful, hand-placed feel. */
  tilt?: number;
  /** Soft coloured glow behind the mascot. */
  glow?: string;
};

/** A small mascot tile that sits at the end of a heading, sized in `em` so it scales with the type. */
export function HeadingMascot({
  shape = "puff",
  face = "sparkle",
  color = "purple",
  size = "0.82em",
  tilt = 0,
  glow = "rgba(139,92,246,0.35)",
}: Props) {
  return (
    <span
      aria-hidden
      className="relative ml-[0.14em] inline-block align-[-0.12em]"
      style={{ width: size, height: size, transform: `rotate(${tilt}deg)` }}
    >
      <span
        className="absolute inset-[18%] rounded-full blur-xl"
        style={{ background: glow }}
      />
      <Mascot shape={shape} face={face} color={color} className="relative size-full" />
    </span>
  );
}

/** Mascots that look good side by side, one per colour. */
const CREW: MascotConfig[] = [
  { shape: "cloud", face: "googly", color: "blue" },
  { shape: "puff", face: "sparkle", color: "indigo" },
  { shape: "sunny", face: "joy", color: "blue" },
  { shape: "flame", face: "googly", color: "peach" },
  { shape: "bloom", face: "sparkle", color: "pink" },
  { shape: "ghost", face: "squint", color: "purple" },
  { shape: "night", face: "googly", color: "purple" },
  { shape: "cloud", face: "squint", color: "teal" },
  { shape: "bloom", face: "joy", color: "red" },
];

/** Three small mascots, overlapping like an avatar stack; a different trio on every visit. */
export function MascotStack({ size = "0.62em" }: { size?: string }) {
  const [crew, setCrew] = useState(() => [CREW[0], CREW[4], CREW[3]]);
  // picked after mount, so the server and the browser first render the same thing
  useEffect(() => {
    const pool = [...CREW];
    setCrew(Array.from({ length: 3 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]));
  }, []);
  return (
    <span aria-hidden className="ml-[0.16em] inline-flex -space-x-[0.09em] align-[-0.04em]">
      {crew.map((m, i) => (
        <span
          key={`${m.shape}-${m.color}`}
          className="relative block rounded-[30%] bg-white p-[0.025em] shadow-[0_4px_14px_rgba(0,0,0,0.12)]"
          style={{ width: size, height: size, zIndex: i, transform: `rotate(${[-7, 4, -3][i]}deg)` }}
        >
          <Mascot {...m} />
        </span>
      ))}
    </span>
  );
}

/** Keeps the last word and the mascot together so the mascot never wraps onto a line of its own. */
export function HeadingEnd({ children, ...mascot }: Props & { children: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap">
      {children}
      <HeadingMascot {...mascot} />
    </span>
  );
}
