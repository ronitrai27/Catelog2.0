"use client";

import { useLayoutEffect } from "react";
import { useTheme } from "next-themes";

/**
 * Keeps the page it is on light, whatever the system or saved theme says. The saved choice is not changed: leaving the
 * page puts the visitor's theme back. (Done on the page itself, because reading the path in the root theme provider
 * would stop the dynamic routes from prerendering.)
 */
export function ForceLight() {
  const { resolvedTheme } = useTheme();
  useLayoutEffect(() => {
    const root = document.documentElement;
    const set = (theme: "light" | "dark") => {
      root.classList.remove(theme === "light" ? "dark" : "light");
      root.classList.add(theme);
      root.style.colorScheme = theme;
    };
    const keep = () => {
      if (root.classList.contains("dark")) set("light");
    };
    set("light");
    // the theme provider applies its own theme after this, and again when the system theme changes
    const observer = new MutationObserver(keep);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      if (resolvedTheme === "dark") set("dark");
    };
  }, [resolvedTheme]);
  return null;
}
