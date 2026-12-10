"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSidebar } from "@/components/ui/sidebar";
import type { Block } from "./chef-blocks";
import type { PipelinePanel } from "./chef-pipeline-context";

const closedKey = (chatId: string) => `catelog:pipe-closed:${chatId}`;

/**
 * Which pipeline the chat shows on the right, and the sidebar around it.
 *  - Opens on its own when a NEW pipeline card arrives in the chat (Chef created or changed the pipeline).
 *  - After a refresh it reopens on the newest pipeline card (cards are saved in the trace), unless the user had
 *    closed that pipeline in this tab (sessionStorage).
 *  - While it is open the sidebar collapses; on close (or leaving the page) it goes back to how the user had it.
 *    The sidebar writes its state to a cookie, so it is restored explicitly rather than left collapsed.
 */
export function usePipelineHost(chatId: string | null, messageIds: string[], blocks: Record<string, Block[]>) {
  // the newest pipeline card in message order: "<message id>:<pipeline id>"
  const newest = useMemo(() => {
    for (const id of [...messageIds].reverse()) {
      const b = [...(blocks[id] ?? [])].reverse().find((x): x is Extract<Block, { kind: "pipeline" }> => x.kind === "pipeline");
      if (b) return { key: `${id}:${b.pipelineId}`, pipelineId: b.pipelineId };
    }
    return null;
  }, [messageIds, blocks]);

  const [openId, setOpenId] = useState<string | null>(null);
  const seen = useRef<{ chatId: string | null; key: string | null; first: boolean }>({ chatId: null, key: null, first: true });

  useEffect(() => {
    if (seen.current.chatId !== chatId) {
      seen.current = { chatId, key: null, first: true };
      setOpenId(null);
    }
    if (!chatId || !newest || newest.key === seen.current.key) return;
    const first = seen.current.first;
    seen.current = { chatId, key: newest.key, first: false };
    let closed: string | null = null;
    try {
      closed = sessionStorage.getItem(closedKey(chatId));
    } catch {
      /* storage unavailable */
    }
    // on load: respect a close in this tab; a new card later in the session always opens it
    if (first && closed === newest.pipelineId) return;
    setOpenId(newest.pipelineId);
  }, [chatId, newest]);

  const open = useCallback(
    (pipelineId: string) => {
      setOpenId(pipelineId);
      try {
        if (chatId) sessionStorage.removeItem(closedKey(chatId));
      } catch {
        /* ignore */
      }
    },
    [chatId],
  );
  const close = useCallback(() => {
    setOpenId((id) => {
      try {
        if (chatId && id) sessionStorage.setItem(closedKey(chatId), id);
      } catch {
        /* ignore */
      }
      return null;
    });
  }, [chatId]);

  // ── sidebar: collapse while open, restore after ──
  const { open: sidebarOpen, setOpen: setSidebarOpen, isMobile } = useSidebar();
  const setter = useRef(setSidebarOpen);
  setter.current = setSidebarOpen;
  const before = useRef<boolean | null>(null);
  useEffect(() => {
    if (isMobile) return;
    if (openId && before.current === null) {
      before.current = sidebarOpen;
      if (sidebarOpen) setter.current(false);
    } else if (!openId && before.current !== null) {
      if (before.current) setter.current(true);
      before.current = null;
    }
    // sidebarOpen is read only when the panel opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, isMobile]);
  useEffect(
    () => () => {
      if (before.current) setter.current(true);
    },
    [],
  );

  const ctx: PipelinePanel = useMemo(() => ({ openId, open }), [openId, open]);
  return { openId, open, close, ctx, isMobile };
}
