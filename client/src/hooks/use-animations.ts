"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * "Load animations" preference (account menu): on by default; off hides Chef and keeps the agent mascots still, for slower devices.
 * Until someone picks, it follows the system's reduced-motion setting. Kept per browser.
 */
const KEY = "catelog_animations";
const EVENT = "catelog-animations-change";

function read(): boolean {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved === "on";
  } catch {
    /* storage unavailable: fall through to the system setting */
  }
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useAnimations(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read, () => true);
  const set = useCallback((next: boolean) => {
    try {
      localStorage.setItem(KEY, next ? "on" : "off");
    } catch {
      /* storage unavailable: nothing to remember */
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [on, set];
}
