"use client";

import { useSyncExternalStore } from "react";

/**
 * "New chat" signal. Navigating to /space is not enough to empty the screen: the first message only rewrites the URL,
 * and Next keeps a visited page's state, so the old chat comes back. The page is keyed on this counter instead.
 */
let count = 0;
const listeners = new Set<() => void>();

export function startNewChat() {
  count++;
  for (const notify of listeners) notify();
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

export const useNewChatKey = () =>
  useSyncExternalStore(
    subscribe,
    () => count,
    () => 0,
  );
