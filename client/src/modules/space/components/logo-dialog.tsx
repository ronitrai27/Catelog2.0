"use client";

import React, { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Shuffle, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AgentLogo } from "./agent-logo";
import {
  COLOR_IDS,
  FACE_IDS,
  Mascot,
  MascotEyes,
  SHAPE_IDS,
  colorLabel,
  encodeMascot,
  faceLabel,
  mascotFromName,
  parseMascot,
  randomMascot,
  shapeLabel,
  swatchBackground,
  tintBackground,
  type MascotConfig,
} from "./mascot";
import { ACCEPT, uploadLogoFile } from "./logo-upload";

type Tab = "mascot" | "image";

const ring = (on: boolean) =>
  on
    ? "ring-2 ring-foreground ring-offset-2 ring-offset-popover"
    : "ring-1 ring-border hover:ring-foreground/40";

export function LogoDialog({
  open,
  onOpenChange,
  name,
  logoUrl,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  logoUrl?: string | null;
  /** Called with the new logoUrl (a `mascot:…` string or an uploaded image URL). */
  onSave: (url: string) => void | Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("mascot");
  const [cfg, setCfg] = useState<MascotConfig>(() => parseMascot(logoUrl) ?? mascotFromName(name));
  const [look, setLook] = useState<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Re-seed from the saved logo each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    const m = parseMascot(logoUrl);
    setCfg(m ?? mascotFromName(name));
    setTab(logoUrl && !m ? "image" : "mascot");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The mascot's eyes follow the cursor.
  useEffect(() => {
    if (!open || tab !== "mascot") return;
    const onMove = (e: PointerEvent) => {
      const r = previewRef.current?.getBoundingClientRect();
      if (!r) return;
      const dx = (e.clientX - (r.left + r.width / 2)) / 260;
      const dy = (e.clientY - (r.top + r.height / 2)) / 260;
      setLook({ x: Math.max(-1, Math.min(1, dx)), y: Math.max(-1, Math.min(1, dy)) });
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [open, tab]);

  const save = async (url: string) => {
    setBusy(true);
    try {
      await onSave(url);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save logo.");
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const url = await uploadLogoFile(file);
      await onSave(url);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const set = (patch: Partial<MascotConfig>) => setCfg((c) => ({ ...c, ...patch }));

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className={`max-h-[92dvh] gap-5 overflow-y-auto p-6 ${tab === "mascot" ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
        <DialogHeader>
          <DialogTitle>Agent logo</DialogTitle>
          <DialogDescription>Pick a mascot, its eyes and its background, or upload your own image.</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
          {(
            [
              ["mascot", "Mascot", Sparkles],
              ["image", "Upload image", ImagePlus],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                tab === id ? "bg-background text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </div>

        {tab === "mascot" ? (
          <div className="grid gap-6 sm:grid-cols-[200px_1fr]">
            <div className="flex flex-col gap-3">
              <div ref={previewRef} className="mx-auto size-48 sm:size-[200px]">
                <Mascot {...cfg} look={look} />
              </div>
              <Button variant="outline" disabled={busy} onClick={() => setCfg(randomMascot())}>
                <Shuffle className="size-3.5" />
                Surprise me
              </Button>
              <Button disabled={busy} onClick={() => void save(encodeMascot(cfg))} className="sm:mt-auto">
                {busy && <Loader2 className="size-4 animate-spin" />}
                Use this mascot
              </Button>
            </div>

            <div className="flex min-w-0 flex-col gap-5">
              <Section label="Mascot">
                <div className="grid grid-cols-4 gap-3">
                  {SHAPE_IDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      title={shapeLabel(s)}
                      aria-label={shapeLabel(s)}
                      aria-pressed={cfg.shape === s}
                      onClick={() => set({ shape: s })}
                      className={`aspect-square rounded-[28%] transition-shadow cursor-pointer ${
                        cfg.shape === s ? ring(true) : "hover:ring-2 hover:ring-foreground/20 hover:ring-offset-2 hover:ring-offset-popover"
                      }`}
                    >
                      <Mascot {...cfg} shape={s} animated={false} look={look} />
                    </button>
                  ))}
                </div>
              </Section>

              <Section label="Eyes">
                <div className="grid grid-cols-5 gap-2">
                  {FACE_IDS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      title={faceLabel(f)}
                      aria-label={faceLabel(f)}
                      aria-pressed={cfg.face === f}
                      onClick={() => set({ face: f })}
                      className={`h-11 rounded-full p-1 transition-shadow cursor-pointer ${ring(cfg.face === f)}`}
                      style={{ background: tintBackground(cfg.color) }}
                    >
                      <MascotEyes face={f} color={cfg.color} />
                    </button>
                  ))}
                </div>
              </Section>

              <Section label="Background">
                <div className="grid grid-cols-6 gap-2.5 sm:grid-cols-12 sm:gap-1.5">
                  {COLOR_IDS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={colorLabel(c)}
                      aria-label={colorLabel(c)}
                      aria-pressed={cfg.color === c}
                      onClick={() => set({ color: c })}
                      className={`aspect-square w-full max-w-7 justify-self-center rounded-full transition-shadow cursor-pointer ${ring(cfg.color === c)}`}
                      style={{ background: swatchBackground(c) }}
                    />
                  ))}
                </div>
              </Section>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void upload(f);
              }}
              className={`flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center transition-colors cursor-pointer disabled:cursor-wait ${
                dragging ? "border-foreground bg-muted" : "border-border hover:border-foreground/40 hover:bg-muted/50"
              }`}
            >
              {busy ? (
                <Loader2 className="size-6 animate-spin text-muted-foreground" />
              ) : logoUrl && !parseMascot(logoUrl) ? (
                <AgentLogo name={name} logoUrl={logoUrl} className="size-16 text-xl" />
              ) : (
                <Upload className="size-6 text-muted-foreground" />
              )}
              <span className="text-sm font-medium text-foreground">Click to upload or drop an image</span>
              <span className="text-xs text-muted-foreground">PNG, JPG, WebP or SVG · max 4 MB · shown square</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
