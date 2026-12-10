"use client";

import { createContext, useContext } from "react";

/** The chat's pipeline panel: which pipeline is open on the right, and how a chip in the chat opens it. */
export type PipelinePanel = { openId: string | null; open: (pipelineId: string) => void };

export const PipelinePanelContext = createContext<PipelinePanel>({ openId: null, open: () => {} });
export const usePipelinePanel = () => useContext(PipelinePanelContext);
