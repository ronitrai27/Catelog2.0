"use client";

import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useAnimations } from "@/hooks/use-animations";
import type { ChefAction, ChefEngine } from "./engine";

type ChefMascotProps = {
  hidden?: boolean;
  /** Waves, works on the laptop and lifts the hat on its own, one after the other. */
  showcase?: boolean;
  /** Pixels per unit: Chef is about 2.7 units tall and 5 wide. */
  scale?: number;
  className?: string;
  ref?: Ref<ChefMascotHandle>;
};

export type ChefMascotHandle = { play: (a: ChefAction) => void };

/**
 * Chef, the 3D octopus, sitting on the top edge of an input bar. Put it inside a `relative` wrapper around the bar:
 * the body rises above the edge and the arms hang over the front. Clicks and typing pass through to the bar; only the
 * body itself is clickable (it waves or lifts its hat). `hidden` makes it duck behind the bar. With "Load animations"
 * off there is no Chef at all, and three.js is never downloaded.
 */
export function ChefMascot(props: ChefMascotProps) {
  const [animations] = useAnimations();
  return animations ? <LiveChef {...props} /> : null;
}

function LiveChef({
  hidden = false,
  showcase = false,
  scale = 44,
  className = "",
  ref,
}: ChefMascotProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ChefEngine | null>(null);
  const [ready, setReady] = useState(false);

  const width = Math.round(scale * 5.6);
  const above = Math.round(scale * 3.1);
  const below = Math.round(scale * 0.85);

  const latest = useRef({ hidden, showcase, size: { width, above, below, scale } });
  latest.current = { hidden, showcase, size: { width, above, below, scale } };

  useImperativeHandle(ref, () => ({ play: (a) => engine.current?.play(a) }), []);

  // three.js is a separate chunk, loaded once the page has settled
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let gone = false;
    const timer = setTimeout(async () => {
      try {
        const { createChef } = await import("./engine");
        if (gone) return;
        const { hidden, showcase, size } = latest.current;
        // starts behind the bar, then pops up
        engine.current = createChef(canvas, size, { showcase });
        engine.current.setHidden(hidden);
        setReady(true);
      } catch (e) {
        console.warn("Chef could not start (is WebGL available?)", e);
      }
    }, 400);
    return () => {
      gone = true;
      clearTimeout(timer);
      engine.current?.dispose();
      engine.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => engine.current?.setHidden(hidden), [hidden]);
  useEffect(() => engine.current?.resize({ width, above, below, scale }), [width, above, below, scale]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ready) return;
    const seen = new IntersectionObserver(([e]) => engine.current?.setOnScreen(e.isIntersecting));
    seen.observe(canvas);
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      engine.current?.lookAt(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + latest.current.size.above));
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      seen.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, [ready]);

  return (
    <div className={`pointer-events-none absolute z-10 ${className}`} style={{ width, height: above + below, top: -above }}>
      <canvas ref={canvasRef} aria-hidden className="block size-full" />
      {ready && !hidden && (
        <button
          type="button"
          aria-label="Say hi to Chef"
          onClick={() => engine.current?.greet()}
          className="pointer-events-auto absolute left-1/2 -translate-x-1/2 cursor-pointer rounded-t-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ width: scale * 2, height: scale * 2.3, top: above - scale * 2.3 }}
        />
      )}
    </div>
  );
}
