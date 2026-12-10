"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { usePathname } from "next/navigation";
import {
  ArrowRight,
  ChevronDown,
  LogOut,
  Sparkles,
} from "lucide-react";
import {
  HomeIso,
  MarketplaceIso,
  MoreIso,
  RunsIso,
  PipelineIso,
  WalletIso,
  TransactionsIso,
  CreatorIso,
  ApprovalsIso,
} from "@/components/sidebar-iso-icons";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { authClient } from "@/lib/auth-client";
import { LogoutDialog } from "@/modules/space/components/logout-dialog";
import {
  ActiveRunsIndicator,
  RecentRunsList,
  useSidebarRuns,
} from "@/modules/space/components/runs/active-runs-pill";
import { ChatHistoryNav } from "@/modules/space/components/chat-history-nav";
import { CardDitherBackground } from "@/components/ui/card-dither-background";
import { LeaderboardBanner } from "@/components/leaderboard-banner";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import {
  ApprovalToaster,
  usePendingApprovalCount,
} from "@/modules/space/components/use-pending-approvals";

/** Collapsed by default under "More". */
const MORE_LINKS: { label: string; href: string; icon: typeof HomeIso }[] = [
  { label: "Wallet", href: "/space/wallet", icon: WalletIso },
  { label: "Transactions", href: "/space/transactions", icon: TransactionsIso },
  { label: "Creator space", href: "/space/creator", icon: CreatorIso },
  { label: "Agents approval", href: "/space/approvals", icon: ApprovalsIso },
];

/** Shared classes for the isometric nav icons (expanded + collapsed rail). */
const ISO_ICON =
  "size-6! text-neutral-700 dark:text-neutral-300 group-data-[collapsible=icon]:text-black dark:group-data-[collapsible=icon]:text-white";

function CountBadge({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <span
      aria-label={`${count} waiting for approval`}
      className={cn(
        "ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white",
        className,
      )}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

const NAV_LINKS = [
  { label: "Home", href: "/space", icon: HomeIso },
  { label: "Marketplace", href: "/space/marketplace", icon: MarketplaceIso },
  { label: "Recent Runs", href: "/space/runs", icon: RunsIso },
  { label: "Agent Pipeline", href: "/space/pipeline", icon: PipelineIso },
];

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { data: session } = authClient.useSession();
  const pathname = usePathname();
  const { active: activeRuns, finished } = useSidebarRuns();
  const [recentOpen, setRecentOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [promoIdx, setPromoIdx] = useState(0);
  const promoRef = React.useRef<HTMLDivElement>(null);
  const promoPaused = React.useRef(false);

  // Auto-slide the footer promo cards every 4s (pauses while hovered).
  React.useEffect(() => {
    const id = setInterval(() => {
      const el = promoRef.current;
      if (!el || promoPaused.current) return;
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % 2;
      el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
    }, 4000);
    return () => clearInterval(id);
  }, []);
  const pendingApprovals = usePendingApprovalCount();
  const wallet = useQuery(api.wallet.getWallet);
  const available = wallet
    ? Math.round((wallet.credits - (wallet.escrow ?? 0)) * 100) / 100
    : null;
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [mounted, setMounted] = useState(false);

  React.useEffect(() => {
    setMounted(true);
    const checkGuest = () => {
      try {
        setIsGuest(localStorage.getItem("catelxg_guest_mode") === "true");
      } catch {
        setIsGuest(false);
      }
    };
    checkGuest();
    window.addEventListener("storage", checkGuest);
    window.addEventListener("catelxg-guest-change", checkGuest);
    return () => {
      window.removeEventListener("storage", checkGuest);
      window.removeEventListener("catelxg-guest-change", checkGuest);
    };
  }, []);

  const user = mounted ? session?.user : undefined;
  const isGuestActive = isGuest || !user;
  const name = isGuestActive
    ? "Guest"
    : user?.name || user?.email?.split("@")[0] || "User";
  const email = isGuestActive ? "Guest Mode" : user?.email || "";
  const avatarImage = isGuestActive ? undefined : user?.image || undefined;
  const initials = isGuestActive
    ? "G"
    : name
        .split(" ")
        .map((n: string) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

  return (
    <>
      <Sidebar
        collapsible="icon"
        className="border-none bg-neutral-100 dark:bg-neutral-900 text-sidebar-foreground"
        {...props}
      >
        <SidebarHeader className="p-3 pb-2 flex flex-row items-center gap-5 shrink-0 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-3 group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:items-center">
          <Image
            src="/icon-192.png"
            alt="Catelog"
            width={32}
            height={32}
            className="hidden size-8 rounded-lg group-data-[collapsible=icon]:block"
          />
          <div className="flex items-center gap-2 overflow-hidden">
            <Image
              src="/logo.svg"
              alt="Logo"
              width={72}
              height={22}
              priority
              className="dark:invert brightness-100 object-contain h-9 w-auto shrink-0 group-data-[collapsible=icon]:hidden"
            />
          </div>
          <SidebarTrigger className="text-black dark:text-white hover:bg-black/5 dark:hover:bg-white/10 shrink-0 group-data-[collapsible=icon]:[&_svg]:size-5!" />
        </SidebarHeader>

        <SidebarContent className="p-2 gap-3 font-sans">
          <Link
            href="/space/connect"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-9 w-full justify-start gap-2 rounded-lg border-neutral-200 bg-white px-3 text-[13px] font-medium text-black shadow-2xs hover:bg-white hover:border-neutral-300 dark:bg-white dark:text-black group-data-[collapsible=icon]:hidden",
            )}
          >
            <span className="flex items-center gap-1.5 shrink-0">
              <Image
                src="/cursor.svg"
                alt="Cursor"
                width={16}
                height={16}
                className="size-4"
              />
              <Image
                src="/claudecode-color.svg"
                alt="Claude Code"
                width={16}
                height={16}
                className="size-4"
              />
              <Image
                src="/codex-color.svg"
                alt="Cursor"
                width={16}
                height={16}
                className="size-5"
              />
            </span>
            <span className="truncate">Catelog MCP</span>
          </Link>
          {/* collapsed rail: the MCP link as a single icon */}
          <Link
            href="/space/connect"
            title="Catelog MCP"
            aria-label="Catelog MCP"
            className="hidden size-9 items-center justify-center self-center rounded-lg border border-neutral-200 bg-white shadow-2xs hover:border-neutral-300 group-data-[collapsible=icon]:flex dark:bg-white"
          >
            <Image src="/mcp.svg" alt="" width={18} height={18} className="size-[18px]" />
          </Link>

          <SidebarGroup className="p-0 mt-4">
            <SidebarMenu className="gap-0.5">
              {NAV_LINKS.map(({ label, href, icon: Icon }) => {
                const active =
                  href === "/space"
                    ? pathname === "/space"
                    : pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={label}
                      render={<Link href={href} />}
                      className="h-9 gap-2.5 rounded-lg px-3 text-[13px] font-medium text-black hover:bg-black/5 hover:text-black data-active:bg-black/[0.07] data-active:text-black dark:text-white dark:hover:text-white dark:hover:bg-white/10"
                    >
                      <Icon className={ISO_ICON} />
                      <span>{label}</span>
                      {href === "/space/runs" && (
                        <ActiveRunsIndicator count={activeRuns.length} />
                      )}
                    </SidebarMenuButton>
                    {href === "/space/runs" && (
                      <>
                        <button
                          type="button"
                          aria-label={
                            recentOpen ? "Hide recent runs" : "Show recent runs"
                          }
                          aria-expanded={recentOpen}
                          onClick={() => setRecentOpen((v) => !v)}
                          className="absolute right-1.5 top-2 flex size-5 cursor-pointer items-center justify-center rounded text-neutral-600 hover:bg-black/5 group-data-[collapsible=icon]:hidden dark:hover:bg-white/10"
                        >
                          <ChevronDown
                            className={cn(
                              "size-4 transition-transform",
                              recentOpen && "rotate-180",
                            )}
                          />
                        </button>
                        {recentOpen && (
                          <RecentRunsList runs={finished} active={activeRuns} />
                        )}
                      </>
                    )}
                  </SidebarMenuItem>
                );
              })}

              {/* collapsed rail: More is replaced by its own links, as icons */}
              {MORE_LINKS.map(({ label, href, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <SidebarMenuItem key={`rail-${href}`} className="hidden group-data-[collapsible=icon]:block">
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={label}
                      render={<Link href={href} />}
                      className="h-9 gap-2.5 rounded-lg px-3 text-black hover:bg-black/5 hover:text-black data-active:bg-black/[0.07] dark:text-white dark:hover:bg-white/10"
                    >
                      <Icon className={ISO_ICON} />
                      <span>{label}</span>
                      {href === "/space/approvals" && pendingApprovals > 0 && (
                        <span className="absolute right-1 top-1 size-2 rounded-full bg-red-500" />
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}

              <SidebarMenuItem className="group-data-[collapsible=icon]:hidden">
                <SidebarMenuButton
                  tooltip="More"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((v) => !v)}
                  className="h-9 cursor-pointer gap-2.5 rounded-lg px-3 text-[13px] font-medium text-black hover:bg-black/5 hover:text-black dark:text-white dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <MoreIso className={ISO_ICON} />
                  <span>More</span>
                  <span className="ml-auto flex items-center gap-1.5 group-data-[collapsible=icon]:hidden">
                    {!moreOpen && (
                      <CountBadge count={pendingApprovals} className="ml-0" />
                    )}
                    <ChevronDown
                      className={cn(
                        "size-4 text-neutral-600 transition-transform",
                        moreOpen && "rotate-180",
                      )}
                    />
                  </span>
                </SidebarMenuButton>
                {moreOpen && (
                  <ul className="mt-0.5 ml-5 flex flex-col gap-0.5 border-l border-dashed border-neutral-600 pl-2 group-data-[collapsible=icon]:hidden dark:border-neutral-700">
                    {MORE_LINKS.map(({ label, href }) => {
                      const active =
                        pathname === href || pathname.startsWith(`${href}/`);
                      return (
                        <li key={href}>
                          <Link
                            href={href}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium text-black hover:bg-black/5 dark:text-white dark:hover:bg-white/10",
                              active && "bg-black/[0.07] dark:bg-white/10",
                            )}
                          >
                            <span className="truncate">{label}</span>
                            {href === "/space/approvals" && (
                              <span
                                className={cn(
                                  "ml-auto flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none",
                                  pendingApprovals > 0
                                    ? "bg-red-500 text-white"
                                    : "bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
                                )}
                              >
                                {pendingApprovals > 9 ? "9+" : pendingApprovals}
                              </span>
                            )}
                            {href === "/space/wallet" && available !== null && (
                              <span
                                className={cn(
                                  "ml-auto flex h-4 items-center rounded-full px-1.5 text-[10px] font-semibold leading-none",
                                  available < 300
                                    ? "bg-amber-400 text-black"
                                    : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
                                )}
                              >
                                {available < 300 ? "Topup" : `${available} cr`}
                              </span>
                            )}
                            {href === "/space/creator" && (
                              <span className="ml-auto flex items-center gap-1">
                                <Image
                                  src="/typescript.png"
                                  alt="TypeScript"
                                  width={14}
                                  height={14}
                                  className="size-3.5 rounded-[3px] object-contain"
                                />
                                <Image
                                  src="/python.png"
                                  alt="Python"
                                  width={14}
                                  height={14}
                                  className="size-3.5 object-contain"
                                />
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </SidebarMenuItem>
            </SidebarMenu>
            <ChatHistoryNav />
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="p-2 pb-3 flex flex-col gap-5">
          {/* Scrollable promo cards: Agent Space + Leaderboard */}
          <div className="group-data-[collapsible=icon]:hidden">
            <div
              ref={promoRef}
              onMouseEnter={() => {
                promoPaused.current = true;
              }}
              onMouseLeave={() => {
                promoPaused.current = false;
              }}
              onScroll={(e) => {
                const el = e.currentTarget;
                setPromoIdx(Math.round(el.scrollLeft / el.clientWidth));
              }}
              style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
              className="flex snap-x snap-mandatory items-stretch gap-2 overflow-x-auto [&::-webkit-scrollbar]:!hidden"
            >
              <div className="w-full shrink-0 snap-center">
          {/* Agent Space Card with Image 1 style Pixel Dither effect */}
          <div className="relative h-full overflow-hidden py-4 px-3 rounded-lg border border-neutral-200/90 dark:border-neutral-800 shadow-2xs bg-white dark:bg-[#0c0c0e]">
            {/* Pixel Dither Background: top white, middle to bottom dither pixels */}
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none overflow-hidden"
              style={{
                maskImage:
                  "linear-gradient(to bottom, transparent 0%, transparent 28%, black 70%, black 100%)",
                WebkitMaskImage:
                  "linear-gradient(to bottom, transparent 0%, transparent 28%, black 70%, black 100%)",
              }}
            >
              <CardDitherBackground />
            </div>

            {/* Card Content */}
            <div className="relative z-10 flex flex-col">
              <div className="flex items-center gap-1.5 mb-1 text-neutral-900 dark:text-neutral-100">
                <Sparkles className="size-3.5 text-neutral-700 dark:text-neutral-300" />
                <span className="text-sm font-semibold tracking-tight">
                  Agent Space
                </span>
              </div>
              <p className="text-[12px] text-neutral-800 dark:text-neutral-300 leading-snug mb-3">
                Turn your agents into products. Publish to the marketplace and
                monetize your work.
              </p>

              {/* Button to visit */}
              <Link
                href="/space/creator"
                className="group/btn flex items-center justify-center gap-1.5 w-fit! py-1.5 px-4 mx-auto rounded-lg text-[10px] font-medium bg-neutral-900 text-white hover:bg-black dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-100 shadow-xs transition-all cursor-pointer"
              >
                <span>Publish Agent</span>
                <ArrowRight className="size-3 group-hover/btn:translate-x-0.5 transition-transform" />
              </Link>
            </div>
          </div>
              </div>
              <div className="w-full shrink-0 snap-center">
                <LeaderboardBanner />
              </div>
            </div>
            <div className="mt-2 flex justify-center gap-1.5" aria-hidden="true">
              {[0, 1].map((i) => (
                <span
                  key={i}
                  className={cn(
                    "h-1 rounded-full transition-all",
                    promoIdx === i
                      ? "w-4 bg-neutral-800 dark:bg-neutral-200"
                      : "w-1.5 bg-neutral-300 dark:bg-neutral-700",
                  )}
                />
              ))}
            </div>
          </div>

          {/* User Profile Card */}
          <div className="flex items-center justify-between gap-2 p-2 rounded-md bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 shadow-2xs group-data-[collapsible=icon]:p-1 group-data-[collapsible=icon]:justify-center transition-all">
            <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
              <Avatar size="sm" className="size-8 shrink-0">
                {avatarImage && <AvatarImage src={avatarImage} alt={name} />}
                <AvatarFallback className="bg-neutral-200 dark:bg-neutral-800 text-foreground text-xs font-semibold">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-col min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
                <span className="text-xs font-medium text-foreground truncate">
                  {name}
                </span>
                <span className="text-[11px] text-muted-foreground truncate">
                  {email}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setLogoutOpen(true)}
              title={isGuestActive ? "Exit Guest Mode" : "Log out"}
              aria-label={isGuestActive ? "Exit Guest Mode" : "Log out"}
              className="size-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0 group-data-[collapsible=icon]:hidden cursor-pointer"
            >
              <LogOut className="size-3.5" />
            </button>
          </div>
        </SidebarFooter>

        <SidebarRail />
      </Sidebar>

      <ApprovalToaster />
      <LogoutDialog open={logoutOpen} onOpenChange={setLogoutOpen} />
    </>
  );
}
