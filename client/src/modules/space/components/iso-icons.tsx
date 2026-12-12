import React from "react";

/** Small colorful isometric cube (agents). */
export function IsoCubeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M12 2 21 7 12 12 3 7Z" fill="#c4b5fd" />
      <path d="M3 7 12 12V22L3 17Z" fill="#6d5ef0" />
      <path d="M21 7 12 12V22L21 17Z" fill="#f59e0b" />
      <path
        d="M12 2 21 7V17L12 22 3 17V7Z M3 7 12 12 21 7 M12 12V22"
        fill="none"
        stroke="rgba(0,0,0,0.18)"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Small colorful isometric layered stack (recipes). */
export function IsoLayersIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M12 13 21 17.5 12 22 3 17.5Z" fill="#38bdf8" />
      <path d="M12 8.5 21 13 12 17.5 3 13Z" fill="#6d5ef0" />
      <path d="M12 4 21 8.5 12 13 3 8.5Z" fill="#f472b6" />
      <path
        d="M12 4 21 8.5 12 13 3 8.5Z M3 13 12 17.5 21 13 M3 17.5 12 22 21 17.5"
        fill="none"
        stroke="rgba(0,0,0,0.18)"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
