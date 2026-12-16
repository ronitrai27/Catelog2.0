"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { PixelStatus, type ChefPhase } from "./chef-pixel-status";
import { LiveMeter, type TokenMeter } from "./chef-token-meter";
import { Tip } from "./tip";
import { ChefMascot } from "./chef-mascot/chef-mascot";
import { motion } from "framer-motion";
import { ArrowUp, Mic, Plus, Square } from "lucide-react";
import { ComposerLoader } from "@/components/application/composer-loader/composer-loader";

/** The chat input that rises from the bottom once a first message is sent: sweeping border, plus, mic, send / stop. */
export function ChefBottomInput({
  onSubmit,
  lockedReason,
  busy = false,
  saving = false,
  onStop,
  meter,
  prefill,
  wide = false,
  phase = null,
  chefHidden = false,
}: {
  /** The chef's live status (thinking / responding / building): a small animated icon at the start of the input. */
  phase?: ChefPhase | null;
  /** Chef ducks behind the bar: while it answers, or when the user scrolls up to read. */
  chefHidden?: boolean;
  /** Split view: the composer fills its column instead of a centred max width. */
  wide?: boolean;
  onSubmit: (text: string) => void;
  /** Set while the chef waits on the human (a run approval): typing is paused and this is shown instead. */
  lockedReason?: string;
  /** The chef is answering: the send button becomes Stop. */
  busy?: boolean;
  /** The last answer is shown but still being saved: typing works, Send waits (so the next message cannot race it). */
  saving?: boolean;
  /** Stop the answer midway. */
  onStop?: () => void;
  /** The running turn's time and token count, shown above the box while the chef works. */
  meter?: RefObject<TokenMeter>;
  /** Text to put back in the input (after a rewind); `nonce` makes the same text apply twice. */
  prefill?: { text: string; nonce: number } | null;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  useEffect(() => {
    if (!prefill) return;
    setText(prefill.text);
    ref.current?.focus();
  }, [prefill]);

  const send = () => {
    const t = text.trim();
    if (!t || lockedReason || busy || saving) return;
    onSubmit(t);
    setText("");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 48 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1], delay: 0.35 }}
      className="w-full shrink-0 px-4 pb-5 pt-2"
    >
      {/* above the box, outside the scrolling chat, so it is in view wherever the user has scrolled */}
      {busy && meter && (
        <div className={wide ? "mb-1.5 w-full" : "mx-auto mb-1.5 max-w-3xl"}>
          <LiveMeter meter={meter} />
        </div>
      )}
      <div className={`relative ${wide ? "w-full" : "mx-auto max-w-3xl"}`}>
      <ChefMascot hidden={chefHidden} scale={30} className="right-14" />
      <ComposerLoader
        colors={["#ddd6fe", "#8b7cf6", "#6d5ef0", "#c4b5fd"]}
        speed={6.5}
        arc={120}
        intensity={0.7}
        bloom={16}
        bloomStrength={0.3}
        radius={26}
      >
        <div className="flex items-center gap-2 p-1.5">
          <Tip label="Add attachment" side="top">
            <button
              type="button"
              aria-label="Add"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-violet-50 text-foreground transition-colors hover:bg-violet-100 dark:bg-neutral-800 dark:hover:bg-neutral-700"
            >
              <Plus className="size-4" />
            </button>
          </Tip>
          {phase && (
            <span className="flex size-5 shrink-0 items-center justify-center">
              <PixelStatus phase={phase} size={13} />
            </span>
          )}
          <input
            ref={ref}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            disabled={!!lockedReason}
            placeholder={lockedReason ?? "Ask me anything"}
            className="min-w-0 flex-1 bg-transparent px-1 text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          <Tip label="Voice input">
            <button
              type="button"
              aria-label="Voice input"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground transition-colors hover:bg-muted"
            >
              <Mic className="size-4" />
            </button>
          </Tip>
          {busy && onStop ? (
            <Tip label="Stop response">
              <button
                type="button"
                aria-label="Stop"
                onClick={onStop}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity hover:opacity-85"
              >
                <Square className="size-3.5 fill-current" />
              </button>
            </Tip>
          ) : (
            <Tip label={saving ? "Saving your last answer…" : "Send message"}>
              <button
                type="button"
                aria-label="Send"
                onClick={send}
                disabled={!text.trim() || !!lockedReason || saving}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white transition-opacity hover:bg-violet-700 disabled:opacity-40"
              >
                <ArrowUp className="size-4" />
              </button>
            </Tip>
          )}
        </div>
      </ComposerLoader>
      </div>
    </motion.div>
  );
}
