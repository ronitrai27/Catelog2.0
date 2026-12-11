import { cn } from "cn";
import { creditsToUsd } from "@/modules/space/mcp-clients";

/** "12.5" -> 12.5, 3 -> 3: no trailing zeros. */
export const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export function fmtDuration(ms: number | null | undefined) {
  if (ms == null) return "-";
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

/** Credit amounts always read the same way: a light purple badge with the word spelled out. */
export function CreditBadge({ value, prefix, className }: { value: number; prefix?: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium leading-none text-black dark:border-violet-800 dark:bg-violet-950/40 dark:text-white",
        className,
      )}
    >
      {prefix ? `${prefix} ` : ""}
      {fmtNum(value)} {value === 1 ? "credit" : "credits"} · {creditsToUsd(value)}
    </span>
  );
}

/** A small isometric coin: the credits icon. */
export function CreditIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("size-3.5 shrink-0", className)}>
      <ellipse cx="8" cy="10" rx="6" ry="3.2" fill="#d97706" />
      <rect x="2" y="7" width="12" height="3" fill="#d97706" />
      <ellipse cx="8" cy="7" rx="6" ry="3.2" fill="#fbbf24" />
      <ellipse cx="8" cy="7" rx="3.6" ry="1.8" fill="none" stroke="#d97706" strokeWidth="0.9" />
    </svg>
  );
}

/**
 * A credit amount with the coin icon: "448 credits". `title` says what the number is (e.g. the most that is held,
 * unused credits returned), so a short label never misleads.
 */
export function Credits({ value, title, className }: { value: number; title?: string; className?: string }) {
  return (
    <span title={title} className={cn("inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums", className)}>
      <CreditIcon />
      {fmtNum(value)} {value === 1 ? "credit" : "credits"}
    </span>
  );
}

/** What a pipeline's total is, in words, for tooltips. */
export const HOLD_HINT = "Held when you press Run: the most this run can cost. You pay only for what each step delivers; the rest comes back.";
