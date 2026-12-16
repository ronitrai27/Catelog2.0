"use client";

import React, { useState } from "react";
import { Camera, Upload } from "lucide-react";
import { AgentLogo } from "./agent-logo";
import { LogoDialog } from "./logo-dialog";
import { isMascotUrl } from "./mascot";

/** Logos are square: 256x256 covers the 40px UI slots at 2x+ and matches the square icons in /public. */
const LOGO_SIZE = 256;
const MAX_INPUT_BYTES = 4 * 1024 * 1024;
export const ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";

/** Fit the image inside a transparent 256x256 PNG, centred, no cropping. */
async function toSquarePng(file: File): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = LOGO_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available.");
    const w = img.naturalWidth || LOGO_SIZE;
    const h = img.naturalHeight || LOGO_SIZE;
    const scale = Math.min(LOGO_SIZE / w, LOGO_SIZE / h);
    const dw = w * scale;
    const dh = h * scale;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (LOGO_SIZE - dw) / 2, (LOGO_SIZE - dh) / 2, dw, dh);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Could not process image."))),
        "image/png",
      ),
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Validate, square-crop and upload an image; resolves with its public URL. */
export async function uploadLogoFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  if (file.size > MAX_INPUT_BYTES) throw new Error("Image must be under 4 MB.");
  const png = await toSquarePng(file);
  const body = new FormData();
  body.append("file", png, "logo.png");
  const res = await fetch("/api/agents/logo", { method: "POST", body });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) throw new Error(data.error ?? "Upload failed.");
  return data.url;
}

/** The agent's logo; clicking it opens the mascot / image picker. */
export function LogoUpload({
  name,
  logoUrl,
  onChange,
  className = "size-14 text-lg",
  showBadge = false,
}: {
  name: string;
  logoUrl?: string | null;
  /** Called with the new logoUrl (`mascot:…` or an uploaded image URL). */
  onChange: (url: string) => void | Promise<void>;
  className?: string;
  /** Always-visible small edit icon at the bottom-right corner. */
  showBadge?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Change logo"
        aria-label="Change logo"
        className="group relative shrink-0 rounded-lg cursor-pointer"
      >
        <AgentLogo name={name} logoUrl={logoUrl} className={className} />
        <span className={`absolute inset-0 ${isMascotUrl(logoUrl) ? "rounded-[30%]" : "rounded-lg"} bg-black/45 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity`}>
          <Camera className="size-4" />
        </span>
        {showBadge && (
          <span className="absolute -bottom-1 -right-1 size-4 rounded-full border border-border bg-background text-muted-foreground flex items-center justify-center shadow-2xs group-hover:text-foreground transition-colors">
            <Upload className="size-2.5" />
          </span>
        )}
      </button>
      <LogoDialog
        open={open}
        onOpenChange={setOpen}
        name={name}
        logoUrl={logoUrl}
        onSave={async (url) => {
          await onChange(url);
        }}
      />
    </>
  );
}
