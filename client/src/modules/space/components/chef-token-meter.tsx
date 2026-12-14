"use client";

import { type RefObject, useEffect, useRef } from "react";

/** Server totals for one turn, sent after each model call. */
export type TurnTokens = { total: number; input: number; output: number; cached: number };

/**
 * What the live counter reads. A plain mutable object, not React state: text arrives many times a second and only
 * the counter itself needs to know.
 */
export type TokenMeter = {
  startedAt: number;
  /** The last total from the server. */
  total: number;
  /** Characters streamed since then, counted as about 4 to a token until the real figure arrives. */
  chars: number;
};

export const newMeter = (): TokenMeter => ({ startedAt: Date.now(), total: 0, chars: 0 });

/** 950 -> "950", 9142 -> "9.1k". */
export const fmtTokens = (n: number) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`);

/** While the chef works: time so far and tokens so far, counting up. It only ever goes up within a turn. */
export function LiveMeter({ meter }: { meter: RefObject<TokenMeter> }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    let turn = 0;
    const draw = () => {
      const m = meter.current;
      if (m.startedAt !== turn) {
        turn = m.startedAt;
        shown = 0;
      }
      const target = m.total + Math.ceil(m.chars / 4);
      // close a part of the gap each frame, so a jump of thousands counts up instead of snapping
      if (target > shown) shown = Math.min(target, shown + Math.max(1, Math.ceil((target - shown) * 0.12)));
      const secs = `${((Date.now() - m.startedAt) / 1000).toFixed(1)}s`;
      const text = shown ? `${secs} · ${shown.toLocaleString()} tokens` : secs;
      if (el.current && el.current.textContent !== text) el.current.textContent = text;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [meter]);
  return (
    <div className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
      <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-violet-500" />
      <span ref={el} data-token-meter className="tabular-nums" />
    </div>
  );
}
