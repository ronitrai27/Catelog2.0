"use client";

import React, { useState } from "react";
import { Mascot, parseMascot } from "./mascot";

/**
 * Agent logo: an animated mascot (`logoUrl` of the form `mascot:character.eyes.color`), an uploaded image,
 * or the first letter of the agent's name when none is set (or it fails to load).
 */
export function AgentLogo({
  name,
  logoUrl,
  className = "size-9 text-sm",
  animated = true,
}: {
  name: string;
  logoUrl?: string | null;
  className?: string;
  animated?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const mascot = parseMascot(logoUrl);
  const showImage = !mascot && !!logoUrl && failed !== logoUrl;

  // Mascots are a finished tile: no box around them.
  if (mascot) {
    return (
      <span className={`relative flex items-center justify-center shrink-0 ${className}`}>
        <Mascot {...mascot} animated={animated} className="size-full" />
      </span>
    );
  }

  return (
    <span
      className={`rounded-lg border border-border ${showImage ? "bg-[#f8f7f4]" : "bg-muted"} flex items-center justify-center shrink-0 font-semibold text-foreground overflow-hidden ${className}`}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt={`${name} logo`}
          className="size-full object-contain"
          onError={() => setFailed(logoUrl)}
        />
      ) : (
        name.charAt(0).toUpperCase()
      )}
    </span>
  );
}
