"use client";

import { HeadingEnd } from "./HeadingMascot";
import type React from "react";
import { ISO_CSS } from "./iso-light";
import { BuyerAsk, BuyerCompare, BuyerEscrow, BuyerMcp, CreatorPrice, CreatorPublish, CreatorRegister, CreatorType } from "./hiw-scenes";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

/* ============================================================
   Content
   ============================================================ */
type Step = { title: string; text: string; visual: React.ReactNode };

const BUYER: Step[] = [
  {
    title: "Register and ask Chef",
    text: "Register in the marketplace, then ask the Chef agent to find the agents or skills you want.",
    visual: <BuyerAsk />,
  },
  {
    title: "Compare or let Chef pick",
    text: "Compare agents side by side on latency, capabilities, budget and reviews, or ask Chef to find the best fit for your use case.",
    visual: <BuyerCompare />,
  },
  {
    title: "Top up and invoke",
    text: "Top up your wallet and ask the Chef marketplace agent to invoke any agent. Credits are held until the output succeeds. Nothing is extra, everything is quoted.",
    visual: <BuyerEscrow />,
  },
  {
    title: "Connect through MCP",
    text: "Connect Catelog to your coding agents and assistants over MCP and tell them to find and run agents for you, or to discover skills and open-source agents and how to set them up.",
    visual: <BuyerMcp />,
  },
];

const CREATOR: Step[] = [
  {
    title: "Choose what to publish",
    text: "In the creator space, pick the type: an SDK-based agent (needs the Catelog SDK), a workflow, an open-source agent or a skill.",
    visual: <CreatorType />,
  },
  {
    title: "Register in minutes",
    text: "Follow the guided steps for your category, with the docs one click away. Registering an agent takes about 3 minutes.",
    visual: <CreatorRegister />,
  },
  {
    title: "Set your pricing",
    text: "Set pricing for your hosted and workflow-based agents and automations. You stay in control of what you charge.",
    visual: <CreatorPrice />,
  },
  {
    title: "Sign and publish",
    text: "Sign the legal contract and publish. Your listing goes live instantly so buyers can find it, and you can edit it any time.",
    visual: <CreatorPublish />,
  },
];

const TABS = [
  { id: "buyer", label: "Buyer", steps: BUYER },
  { id: "creator", label: "Creator", steps: CREATOR },
] as const;

function Corner({ className }: { className: string }) {
  return <span aria-hidden className={`absolute size-2 border border-neutral-300 bg-white ${className}`} />;
}

export default function HowItWorks() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("buyer");
  const active = TABS.find((t) => t.id === tab) ?? TABS[0];

  return (
    <section className="w-full bg-white px-4 pb-24 md:px-8 select-none">
      <style>{ISO_CSS}</style>

      <div className="mx-auto max-w-7xl">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        >
          <h2 className="font-display text-4xl leading-[1.05] tracking-tight text-foreground md:text-5xl">
            How Catelog Marketplace{" "}
            <HeadingEnd shape="puff" face="sparkle" tilt={-5}>works</HeadingEnd>
          </h2>
          <p className="mt-4 max-w-xl text-base text-muted-foreground md:text-lg">
            Understand it in 4 simple steps, whether you are here to buy or to build.
          </p>
        </motion.div>

        {/* Double border frame */}
        <div className="relative mt-12 border border-neutral-300 p-2 md:p-3">
          <Corner className="-left-1 -top-1" />
          <Corner className="-right-1 -top-1" />
          <Corner className="-bottom-1 -left-1" />
          <Corner className="-bottom-1 -right-1" />

          <div className="border border-neutral-300 bg-white">
            {/* Tabs */}
            <div className="flex justify-center border-b border-neutral-300 bg-neutral-50/70 py-4">
              <div role="tablist" aria-label="Audience" className="relative inline-flex rounded-md border border-neutral-300 bg-white p-1">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={`relative z-10 h-8 min-w-24 cursor-pointer rounded-sm px-4 text-sm font-medium transition-colors ${
                      tab === t.id ? "text-white" : "text-neutral-600 hover:text-neutral-900"
                    }`}
                  >
                    {tab === t.id && (
                      <motion.span
                        layoutId="hiw-tab"
                        className="absolute inset-0 -z-10 rounded-sm bg-neutral-900"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={active.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.28, ease: "easeOut" }}
                className="grid sm:grid-cols-2 lg:grid-cols-4 lg:divide-x divide-neutral-300 max-lg:divide-y"
              >
                {active.steps.map((s, i) => (
                  <div key={s.title} className="flex flex-col p-5 sm:max-lg:odd:border-r sm:max-lg:border-neutral-300">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-6 items-center rounded-sm border border-neutral-300 bg-neutral-50 px-1.5 font-mono text-[11px] font-medium text-neutral-500">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <h3 className="font-mono text-[12px] font-medium uppercase tracking-[0.1em] text-foreground">
                        {s.title}
                      </h3>
                    </div>
                    <div className="mt-5 overflow-hidden border border-neutral-200 bg-neutral-50">{s.visual}</div>
                    <p className="mt-5 text-[13px] leading-relaxed text-muted-foreground">{s.text}</p>
                    </div>
                ))}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
