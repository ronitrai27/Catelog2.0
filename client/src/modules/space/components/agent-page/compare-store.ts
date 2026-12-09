"use client";

import { useCallback, useSyncExternalStore } from "react";
import { toast } from "sonner";

/**
 * The agents picked for comparison (at most 3) and whether the comparison dialog is open. Lives outside React so the
 * header button, the similar-agents cards, the bottom bar and the dialog all share it; kept in sessionStorage so the
 * picks survive moving between agent pages in the same tab.
 */
export const MAX_COMPARE = 3;
const KEY = "catelog:compare";

export type CompareItem = { slug: string; name: string; logoUrl?: string | null };
/** `view` = show the comparison table (otherwise the picker) while the dialog is open. */
type State = { items: CompareItem[]; open: boolean; view: boolean };

const EMPTY: State = { items: [], open: false, view: false };
let state: State = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as CompareItem[];
    const items = Array.isArray(raw) ? raw.filter((i) => i && typeof i.slug === "string" && typeof i.name === "string").slice(0, MAX_COMPARE) : [];
    if (items.length) state = { items, open: false, view: false };
  } catch {
    /* unreadable: start empty */
  }
}

function set(next: State) {
  state = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next.items));
  } catch {
    /* private mode: the picks just are not remembered */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const getSnapshot = () => {
  load();
  return state;
};
const getServerSnapshot = () => EMPTY;

/** Adds the agents (in order) up to the limit; says so when one does not fit. Returns whether all of them are in. */
function addMany(add: CompareItem[]): boolean {
  load();
  const items = [...state.items];
  let full = false;
  for (const a of add) {
    if (items.some((i) => i.slug === a.slug)) continue;
    if (items.length >= MAX_COMPARE) {
      full = true;
      break;
    }
    items.push({ slug: a.slug, name: a.name, logoUrl: a.logoUrl ?? null });
  }
  if (items.length !== state.items.length) set({ ...state, items });
  if (full) toast.info(`You can compare up to ${MAX_COMPARE} agents. Remove one to add another.`);
  return !full;
}

export function useCompare() {
  const s = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const add = useCallback((...a: CompareItem[]) => addMany(a), []);
  const remove = useCallback((slug: string) => set({ ...state, items: state.items.filter((i) => i.slug !== slug) }), []);
  const clear = useCallback(() => set({ items: [], open: false, view: false }), []);
  const setOpen = useCallback((open: boolean, view = false) => set({ ...state, open, view: open && view }), []);
  const setView = useCallback((view: boolean) => set({ ...state, view }), []);
  return {
    items: s.items,
    open: s.open,
    view: s.view,
    full: s.items.length >= MAX_COMPARE,
    has: (slug: string) => s.items.some((i) => i.slug === slug),
    add,
    remove,
    clear,
    setOpen,
    setView,
  };
}
