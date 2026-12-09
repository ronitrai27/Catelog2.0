import { cn } from "cn";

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
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-violet-100 px-1.5 py-0.5 text-[11px] font-medium leading-none text-violet-700 dark:bg-violet-950 dark:text-violet-300",
        className,
      )}
    >
      {prefix ? `${prefix} ` : ""}
      {fmtNum(value)} {value === 1 ? "credit" : "credits"}
    </span>
  );
}
