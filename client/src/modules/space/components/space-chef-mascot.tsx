"use client";

import { useState, useRef, useEffect } from "react";
// import { Mascot } from "page-mascot"; // mascot disabled for a more professional look
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { ChefBottomInput } from "./chef-bottom-input";
import { ChefMascot } from "./chef-mascot/chef-mascot";
import { useRouter } from "next/navigation";
import { ChefMessages, chefPhase, useChefChat, type ChatMsg } from "./chef-chat";
import { PipelinePanelContext } from "./chef-pipeline-context";
import { usePipelineHost } from "./chef-pipeline-host";
import { PipelineWorkbench } from "./pipeline/pipeline-workbench";
// import {
//   Tooltip,
//   TooltipContent,
//   TooltipProvider,
//   TooltipTrigger,
// } from "@/components/ui/tooltip";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { RecipeCards } from "./recipe-cards";
import { TryAgents } from "./try-agents";
import {
  ArrowUp,
  Bot,
  Search,
  Code2,
  FileText,
  BarChart3,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";

interface AgentItem {
  id: string;
  name: string;
  role: string;
  icon: React.ElementType;
  badge?: string;
}

const AGENTS: AgentItem[] = [
  {
    id: "lead",
    name: "Lead Orchestrator",
    role: "Coordinates task execution & plan breakdown",
    icon: Bot,
    badge: "Primary",
  },
  {
    id: "research",
    name: "Deep Research",
    role: "Web synthesis & verified academic citations",
    icon: Search,
    badge: "Web Active",
  },
  {
    id: "code",
    name: "Code Architect",
    role: "Full-stack code generation & review",
    icon: Code2,
    badge: "v2.4",
  },
  {
    id: "writer",
    name: "Technical Writer",
    role: "PRDs, system architecture & API specifications",
    icon: FileText,
  },
  {
    id: "analytics",
    name: "Data Analyst",
    role: "Metrics modeling & forecasting",
    icon: BarChart3,
  },
  {
    id: "security",
    name: "Security Sentinel",
    role: "Vulnerability analysis & compliance auditing",
    icon: ShieldCheck,
    badge: "Shielded",
  },
];

interface AgentTarget {
  id: string;
  name: string;
  src: string;
  invertOnDark?: boolean;
}

const AGENT_TARGETS: AgentTarget[] = [
  { id: "codex", name: "Codex", src: "/codex-color.svg" },
  { id: "claude-code", name: "Claude Code", src: "/claudecode-color.svg" },
  { id: "cursor", name: "Cursor", src: "/cursor.svg", invertOnDark: true },
  { id: "hermes", name: "Hermes Agent", src: "/hermesagent.svg" },
];

const PLACEHOLDER_STRINGS = [
  "Ask for Leads generation agent.",
  "Ask for Outreach agent.",
  "Find Jobs relevant to your Resume.",
  "Give any Topic to research deep , and compare different agents.",
];

/** Content that fades and folds away smoothly once the first message is sent. */
function Fade({
  show,
  children,
  delay = 0,
  overflow = false,
}: {
  show: boolean;
  children: React.ReactNode;
  /** Seconds to wait before the entrance animation, for a staggered reveal. */
  delay?: number;
  /** Let content reach outside the box (Chef sits above the input bar). */
  overflow?: boolean;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className={`flex w-full flex-col items-center ${overflow ? "relative z-10" : "overflow-hidden"}`}
          initial={{ opacity: 0, y: 14 }}
          animate={{
            opacity: 1,
            y: 0,
            transition: { duration: 0.55, ease: "easeOut", delay },
          }}
          exit={{
            opacity: 0,
            height: 0,
            transition: { duration: 0.6, ease: "easeInOut" },
          }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Chef on the start screen's input bar: ducks behind it as the bar fades away. */
function HomeChef() {
  const present = useIsPresent();
  return <ChefMascot hidden={!present} scale={34} className="right-3" />;
}

export function SpaceChefMascot({ chatId }: { chatId?: string }) {
  const [sent, setSent] = useState(!!chatId);
  const [activeChatId, setActiveChatId] = useState<string | null>(
    chatId ?? null,
  );
  const chat = useChefChat(activeChatId);
  // scrolled up to read: Chef ducks so nothing is covered
  const [scrolledUp, setScrolledUp] = useState(false);
  // the pipeline panel on the right (opens with Chef's pipeline card; collapses the sidebar while open)
  const messageIds = chat.messages.map((m) => m.id);
  const pipe = usePipelineHost(activeChatId, messageIds, chat.blocks);
  const split = !!pipe.openId && !pipe.isMobile;
  const [prefill, setPrefill] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  /** Rewind to just before a question: the chat and the chef's history go back, and its text returns to the input. */
  const handleRewind = async (m: ChatMsg) => {
    const text = await chat.rewind(m);
    if (text !== null) setPrefill({ text, nonce: Date.now() });
  };
  const router = useRouter();
  const { data: session, isPending: sessionPending } = authClient.useSession();

  /** Back to the start screen. The chat stays in History. */
  const clearChat = () => {
    setSent(false);
    setActiveChatId(null);
    router.push("/space");
  };

  /** First message creates the chat id and puts it in the URL; every message then goes to the chef route. */
  const sendMessage = (text: string) => {
    // Guests (and a missing session) can look around but not chat: say so before anything is sent
    let guest = false;
    try {
      guest = localStorage.getItem("catelxg_guest_mode") === "true";
    } catch {
      /* storage unavailable: the server still checks */
    }
    // dev testing mode (NEXT_PUBLIC_CHEF_TESTING_MODE=on): guests can talk to the chef; nothing is saved for them
    const testingMode = process.env.NEXT_PUBLIC_CHEF_TESTING_MODE === "on";
    if (!testingMode && (guest || (!sessionPending && !session))) {
      toast.error("You need to log in first.", {
        description: "Sign in to chat with the chef.",
        action: { label: "Log in", onClick: () => router.push("/auth") },
      });
      return;
    }
    let id = activeChatId;
    if (!id) {
      id = crypto.randomUUID();
      setActiveChatId(id);
      window.history.replaceState(
        window.history.state,
        "",
        `/space/chat/${id}`,
      );
    }
    setSent(true);
    // a busy server did not take the message: put it back so nothing has to be typed again
    void chat.send(id, text).then((r) => {
      if (r === "not_taken") setPrefill({ text, nonce: Date.now() });
    });
  };
  // const [tooltipOpen, setTooltipOpen] = useState(false);
  // const hideTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [promptInput, setPromptInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Smooth, slow typewriter effect for placeholder
  const [placeholderText, setPlaceholderText] = useState("");
  const [stringIndex, setStringIndex] = useState(0);
  const [charIndex, setCharIndex] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const currentStr = PLACEHOLDER_STRINGS[stringIndex];

    const typeSpeed = isDeleting ? 40 : 100; // Slow, deliberate typing speed

    const timer = setTimeout(() => {
      if (!isDeleting) {
        if (charIndex < currentStr.length) {
          setPlaceholderText(currentStr.slice(0, charIndex + 1));
          setCharIndex((prev) => prev + 1);
        } else {
          // Pause at complete string before deleting
          setTimeout(() => setIsDeleting(true), 2400);
        }
      } else {
        if (charIndex > 0) {
          setPlaceholderText(currentStr.slice(0, charIndex - 1));
          setCharIndex((prev) => prev - 1);
        } else {
          setIsDeleting(false);
          setStringIndex((prev) => (prev + 1) % PLACEHOLDER_STRINGS.length);
        }
      }
    }, typeSpeed);

    return () => clearTimeout(timer);
  }, [charIndex, isDeleting, stringIndex]);

  // const handleMascotClick = () => {
  //   setTooltipOpen(true);
  //   if (hideTimerRef.current) {
  //     clearTimeout(hideTimerRef.current);
  //   }
  //   hideTimerRef.current = setTimeout(() => {
  //     setTooltipOpen(false);
  //   }, 3200);
  // };

  // useEffect(() => {
  //   return () => {
  //     if (hideTimerRef.current) {
  //       clearTimeout(hideTimerRef.current);
  //     }
  //   };
  // }, []);

  // "Build with Chef" on the pipeline page leaves a starter sentence here; take it once and focus the input
  useEffect(() => {
    try {
      const prefill = sessionStorage.getItem("catelog:chef-prefill");
      if (!prefill) return;
      sessionStorage.removeItem("catelog:chef-prefill");
      setPromptInput(prefill);
      requestAnimationFrame(() => inputRef.current?.focus());
    } catch {
      /* storage unavailable: nothing to prefill */
    }
  }, []);

  const handleSelectRecipe = (recipePrompt: string) => {
    setPromptInput(recipePrompt);
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const submit = () => {
    const text = promptInput.trim();
    if (!text) return;
    setPromptInput("");
    sendMessage(text);
  };

  return (
    <PipelinePanelContext.Provider value={pipe.ctx}>
    <div className="relative flex h-full w-full min-h-0 flex-row">
    <div className="relative flex h-full min-w-[340px] flex-1 flex-col select-none">
      <div
        onScroll={(e) => {
          const el = e.currentTarget;
          setScrolledUp(el.scrollHeight - el.clientHeight - el.scrollTop > 60);
        }}
        // the space under the last reply is where Chef sits
        className={`flex-1 min-h-0 flex flex-col overflow-y-auto px-4 pt-4 md:pt-6 2xl:pt-14 scrollbar-thin ${sent ? "pb-24" : "pb-4 md:pb-6 2xl:pb-14"}`}
      >
        <motion.div
          layout
          className={`w-full flex flex-col items-center ${split ? "" : "max-w-4xl 2xl:max-w-5xl mx-auto"} ${sent ? "mt-0 flex-1" : "my-auto"}`}
        >
          {/* Mascot & Heading */}
          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="relative flex flex-col items-center mb-3 2xl:mb-5"
          >
            {/* Chef mascot disabled: keeps the home page serious and professional.
            <TooltipProvider>
              <Tooltip open={tooltipOpen} onOpenChange={setTooltipOpen}>
                <TooltipTrigger
                  render={<div />}
                  onClick={handleMascotClick}
                  className="inline-block cursor-pointer outline-none focus:outline-none bg-transparent border-0 p-0 transition-transform active:scale-95"
                >
                  <div className="2xl:hidden">
                    <Mascot
                      directions="/mascots/chef-directions.webp"
                      reactions="/mascots/chef-reactions.webp"
                      size={sent ? 90 : 120}
                      label="Chef Mascot"
                    />
                  </div>
                  <div className="hidden 2xl:block">
                    <Mascot
                      directions="/mascots/chef-directions.webp"
                      reactions="/mascots/chef-reactions.webp"
                      size={sent ? 90 : 120}
                      label="Chef Mascot"
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent
                  side="top"
                  sideOffset={8}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg shadow-lg border border-border/70 bg-neutral-900 text-neutral-100 dark:bg-white dark:text-neutral-900 tracking-tight"
                >
                  hy, im chef , are u ready to cook with me ?
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            */}

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
              {/* <h2 className="text-sm md:text-base 2xl:text-lg font-medium text-foreground tracking-tight">
              What are we cooking up today?
            </h2> */}
              <Fade show={!sent} delay={0.12}>
                <button
                  type="button"
                  onClick={() => router.push("/space/connect")}
                  className="inline-flex my-6! cursor-pointer items-center gap-2 rounded-full border border-border dark:border-neutral-800 bg-linear-to-br from-white via-white to-neutral-300 dark:from-neutral-900 dark:via-neutral-900 dark:to-neutral-800 px-3 py-1 text-[11px] 2xl:text-xs font-medium text-foreground tracking-tight shadow-2xs transition-all duration-150 hover:bg-neutral-100/60 dark:hover:bg-neutral-900 active:scale-[0.98]"
                >
                  Plug your agent into catelog
                  <span className="flex items-center gap-1.5">
                    {AGENT_TARGETS.map((t) => (
                      <img
                        key={t.id}
                        src={t.src}
                        alt={t.name}
                        className={`size-5 ${t.invertOnDark ? "dark:invert" : ""}`}
                      />
                    ))}
                  </span>
                </button>
              </Fade>
            </div>
          </motion.div>

          <Fade show={!sent} delay={0.24} overflow>
            {/* Ultra-slim Linear-Style Input Bar */}
            <div
              className={`relative w-full mb-5 mt-4 max-sm:mt-24 transition-[max-width] duration-1000 ease-in-out ${
                promptInput.length > 0 ? "max-w-3xl" : "max-w-2xl"
              }`}
            >
              <HomeChef />
              {/* Outer ring (Cloudflare-style) */}
              {/* Outer ring: grey border, rounded-md */}
              <div className="relative rounded-md! border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900/40 p-1.5 transition-colors duration-200 focus-within:border-neutral-400 dark:focus-within:border-neutral-500">
                <div className="relative group rounded-sm! border border-border/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 pl-4 pr-1.5 py-2 2xl:py-2.5 shadow-2xs transition-all duration-200 focus-within:border-neutral-400 dark:focus-within:border-neutral-600 focus-within:bg-background focus-within:shadow-xs flex items-center gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={placeholderText}
                    className="flex-1 bg-transparent text-xs 2xl:text-sm text-foreground placeholder:text-muted-foreground outline-none leading-none"
                  />

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-lg text-muted-foreground hidden sm:inline font-mono pr-0.5">
                      ↵
                    </span>
                    <button
                      type="button"
                      onClick={submit}
                      disabled={!promptInput.trim()}
                      className="size-6 2xl:size-7 rounded-md bg-foreground text-background inline-flex items-center justify-center transition-all duration-150 disabled:opacity-25 disabled:cursor-not-allowed hover:opacity-90 active:scale-95"
                    >
                      <ArrowUp className="size-3.5 2xl:size-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </Fade>

          <Fade show={!sent} delay={0.36}>
            <TryAgents />
          </Fade>

          <Fade show={!sent} delay={0.48}>
            {/* Try These Recipes: 4 Compact Gradient Boxes */}
            <div className="w-full mt-6 2xl:mt-7">
              <RecipeCards onSelect={handleSelectRecipe} />
            </div>
          </Fade>
          {sent && (
            <ChefMessages
              chatId={activeChatId}
              onAnswer={chat.answer}
              messages={chat.messages}
              traces={chat.traces}
              blocks={chat.blocks}
              tokens={chat.tokens}
              busy={chat.busy}
              errors={chat.errors}
              compaction={chat.compaction}
              compactionSummary={chat.compactionSummary}
              onRetry={chat.retry}
              onSelectAgent={sendMessage}
              onRewind={handleRewind}
              rewindDisabled={!!chat.openProposal}
              wide={split}
            />
          )}
        </motion.div>
      </div>
      {sent && (
        <ChefBottomInput
          onSubmit={sendMessage}
          busy={chat.busy}
          saving={chat.saving}
          onStop={chat.stop}
          meter={chat.meter}
          prefill={prefill}
          wide={split}
          chefHidden={chat.busy || scrolledUp}
          phase={chefPhase(chat.messages, chat.blocks, chat.busy)}
          lockedReason={
            chat.openProposal
              ? "Confirm or deny the agent run above to continue"
              : undefined
          }
        />
      )}
    </div>
    {/* the pipeline panel: slides in from the right at 60% of the width; full screen on small screens */}
    <AnimatePresence initial={false}>
      {pipe.openId && (
        <motion.aside
          key="pipeline-panel"
          initial={pipe.isMobile ? { opacity: 0, y: 24 } : { width: 0, opacity: 0 }}
          animate={pipe.isMobile ? { opacity: 1, y: 0 } : { width: "60%", opacity: 1 }}
          exit={pipe.isMobile ? { opacity: 0, y: 24 } : { width: 0, opacity: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 34, mass: 0.9 }}
          className={
            pipe.isMobile
              ? "fixed inset-0 z-50 bg-background"
              : "relative h-full min-w-0 overflow-hidden border-l border-border/80 dark:border-neutral-700/60"
          }
          aria-label="Pipeline"
        >
          {/* fixed inner width while the panel animates, so the canvas does not reflow every frame */}
          <div className="h-full w-full md:min-w-[440px]">
            <PipelineWorkbench pipelineId={pipe.openId} chatId={activeChatId} onClose={pipe.close} />
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
    </div>
    </PipelinePanelContext.Provider>
  );
}

