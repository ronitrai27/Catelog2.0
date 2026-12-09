"use client";

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";

/**
 * Open/closed state of every trace collapsible, kept outside React. The trace swaps element trees while a turn
 * runs and when it ends, which remounts its components; state kept inside them is lost, state kept here is not.
 * A toggle by the user is stored and wins from then on; until then the caller's default applies.
 */
const saved = new Map<string, boolean>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** Scopes the keys to one chat message, so "steps" of two messages never share a state. */
export const TraceScope = createContext("");

/** [open, setOpen, touched]: `fallback` is used until the user (or an auto-close) has set a value. */
export function useTraceOpen(key: string, fallback: boolean): [boolean, (open: boolean) => void, boolean] {
  const scope = useContext(TraceScope);
  const k = `${scope}:${key}`;
  const value = useSyncExternalStore(
    subscribe,
    () => saved.get(k),
    () => undefined,
  );
  const set = useCallback(
    (open: boolean) => {
      saved.set(k, open);
      for (const fn of listeners) fn();
    },
    [k],
  );
  return [value ?? fallback, set, value !== undefined];
}
