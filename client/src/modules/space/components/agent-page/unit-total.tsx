"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { affordableUnits, microsToCredits, requestedUnits, runQuote, unitsProblem, type PlanMicros } from "@/lib/agent-display";
import { api } from "../../../../../convex/_generated/api";
import type { FormValues } from "./schema-form";

const credits = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")} credits`;

/**
 * Live total for a per-unit run while the count is typed. `blocked` turns Run off (over the limit, or the wallet
 * is short); the server checks the same things again when the input is sent. `line` is null for other plans.
 */
export function useUnitTotal(plan: PlanMicros | null | undefined, values: FormValues | null, inputSchemaJson: string) {
  const wallet = useQuery(api.wallet.getWallet, plan ? {} : "skip");
  if (plan?.shape !== "per_unit" || !values) return { blocked: false, line: null };

  const units = requestedUnits(plan, values, inputSchemaJson);
  const problem = unitsProblem(plan, units);
  const cost = microsToCredits(runQuote(plan, units ?? undefined).holdMicros ?? 0);
  const available = wallet ? Math.max(0, Math.round((wallet.credits - wallet.escrow) * 100) / 100) : null;
  const short = !problem && available !== null && cost > available;
  const most = short && available !== null ? affordableUnits(plan, available) : 0;
  const count = units ?? plan.maxUnitsPerRun;
  const what = count === undefined ? "This run" : `${count} ${plan.unitLabel}${count === 1 ? "" : "s"}`;

  const line = problem ? (
    <p className="text-xs text-red-600">{problem}</p>
  ) : short ? (
    <p className="text-xs text-red-600">
      You need {credits(cost)} and have {credits(available ?? 0)}.{" "}
      {most > 0 ? `Your balance covers up to ${most} ${plan.unitLabel}${most === 1 ? "" : "s"}. ` : ""}
      <Link href="/space/wallet" className="underline underline-offset-2">
        Top up
      </Link>
    </p>
  ) : (
    <p className="text-xs tabular-nums text-muted-foreground">
      {what} = <span className="font-semibold text-foreground">{credits(cost)}</span>, held when you press Run. You pay only for delivered {plan.unitLabel}s.
    </p>
  );
  return { blocked: !!problem || short, line };
}
