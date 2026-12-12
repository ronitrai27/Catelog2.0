"use client";

import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import {
  CheckCircle2,
  Loader2,
  Lock,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { loadRazorpay } from "@/lib/razorpay-checkout";
import {
  INR_PER_USD,
  MAX_TOPUP_USD,
  MIN_TOPUP_USD,
  quoteTopup,
  TOPUP_PRESETS_USD,
  topupAmountError,
} from "@/lib/topup-pricing";
import { api } from "../../../../../convex/_generated/api";

const inr = (n: number) =>
  `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const num = (n: number) => n.toLocaleString("en-US");

function errorMessage(e: unknown, fallback: string) {
  if (e instanceof ConvexError && typeof e.data === "string") return e.data;
  return fallback;
}

/** Next bonus step above the current amount, for the upsell hint. */
function nextTier(amountUsd: number) {
  if (amountUsd < 10) return { at: 10, pct: 10 };
  if (amountUsd < 20) return { at: 20, pct: 20 };
  return null;
}

export function TopupPanel({ currentCredits }: { currentCredits: number }) {
  const createOrder = useAction(api.razorpay.createOrder);
  const verifyPayment = useAction(api.razorpay.verifyPayment);

  const [input, setInput] = useState("10");
  const [paying, setPaying] = useState(false);
  const [lastAdded, setLastAdded] = useState<number | null>(null);

  const amountUsd = Number(input);
  const amountError =
    input.trim() === "" ? "Enter an amount." : topupAmountError(amountUsd);
  const quote = useMemo(
    () => (amountError ? null : quoteTopup(amountUsd)),
    [amountError, amountUsd],
  );
  const upsell = quote ? nextTier(quote.amountUsd) : null;

  const pay = async () => {
    if (!quote || paying) return;
    setPaying(true);
    setLastAdded(null);
    try {
      await loadRazorpay();
      const order = await createOrder({ amountUsd: quote.amountUsd });
      if (!window.Razorpay) throw new Error("Razorpay failed to load.");
      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        order_id: order.orderId,
        name: "Catelog",
        description: `${num(order.totalCredits)} credits`,
        prefill: { email: order.email, name: order.name },
        theme: { color: "#0f2557" },
        handler: async (res) => {
          try {
            const result = await verifyPayment({
              orderId: res.razorpay_order_id,
              paymentId: res.razorpay_payment_id,
              signature: res.razorpay_signature,
            });
            setLastAdded(result.credits);
            toast.success(
              `${num(result.credits)} credits added to your wallet`,
            );
          } catch (e) {
            toast.error(
              errorMessage(
                e,
                "Payment received but not verified yet. It will be credited shortly.",
              ),
            );
          } finally {
            setPaying(false);
          }
        },
        modal: { ondismiss: () => setPaying(false) },
      });
      rzp.on("payment.failed", (res) => {
        toast.error(
          res.error?.description ?? "Payment failed. No money was taken.",
        );
      });
      rzp.open();
    } catch (e) {
      toast.error(
        errorMessage(
          e,
          e instanceof Error ? e.message : "Could not start the payment.",
        ),
      );
      setPaying(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      {/* Amount picker */}
      <div className="rounded-xl border border-neutral-300 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-950">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Top up credits
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              $1 = 100 credits · charged in INR at a fixed {inr(INR_PER_USD)}{" "}
              per $1
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
          {TOPUP_PRESETS_USD.map((p) => {
            const q = quoteTopup(p);
            const selected = quote?.amountUsd === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => setInput(String(p))}
                aria-pressed={selected}
                className={`relative flex flex-col items-start rounded-lg border p-3.5 text-left transition-all cursor-pointer ${
                  selected
                    ? "border-[#0f2557] bg-[#0f2557]/[0.04] ring-1 ring-[#0f2557] dark:border-sky-400 dark:bg-sky-400/5 dark:ring-sky-400"
                    : "border-neutral-300 hover:border-neutral-300 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:border-neutral-700 dark:hover:bg-neutral-900"
                }`}
              >
                {p === 20 && (
                  <span className="absolute -top-2 right-2.5 rounded-full bg-[#0f2557] px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider text-white dark:bg-sky-500">
                    Popular
                  </span>
                )}
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-lg font-semibold tracking-tight text-foreground">
                    {usd(p)}
                  </span>
                  {q.bonusPct > 0 ? (
                    <span className="rounded-sm bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
                      +{q.bonusPct}%
                    </span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">
                      No bonus
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {inr(q.amountInr)}
                </span>
                <span className="mt-2.5 text-xs font-medium text-foreground">
                  {num(q.totalCredits)} credits
                </span>
                {q.bonusCredits > 0 && (
                  <span className="text-[10px] text-violet-600 dark:text-violet-400">
                    incl. {num(q.bonusCredits)} bonus
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-5">
          <label
            htmlFor="topup-amount"
            className="text-xs font-medium text-foreground"
          >
            Custom amount
          </label>
          <div
            className={`mt-1.5 flex h-10 items-center rounded-lg border bg-white px-3 transition-colors focus-within:ring-2 focus-within:ring-[#0f2557]/15 dark:bg-neutral-950 ${
              amountError && input !== ""
                ? "border-red-400/70"
                : "border-neutral-300 focus-within:border-[#0f2557] dark:border-neutral-800"
            }`}
          >
            <span className="text-sm text-muted-foreground">$</span>
            <input
              id="topup-amount"
              inputMode="decimal"
              value={input}
              onChange={(e) => setInput(e.target.value.replace(/[^\d.]/g, ""))}
              className="ml-1.5 h-full flex-1 bg-transparent text-sm font-medium text-foreground outline-none"
              placeholder={String(MIN_TOPUP_USD)}
            />
            {quote && (
              <span className="text-xs text-muted-foreground">
                ≈ {inr(quote.amountInr)}
              </span>
            )}
          </div>
          <p
            className={`mt-1.5 text-[11px] ${amountError ? "text-red-500" : "text-muted-foreground"}`}
          >
            {amountError ??
              `Between ${usd(MIN_TOPUP_USD)} and ${usd(MAX_TOPUP_USD)}.`}
          </p>
        </div>

        {upsell && quote && (
          <div className="mt-4 flex items-center gap-2.5 rounded-sm border border-violet-200 bg-violet-50 px-3 py-2.5 dark:border-violet-500/30 dark:bg-violet-500/10">
            <TrendingUp className="size-4 shrink-0 text-violet-600 dark:text-violet-300" />
            <p className="text-xs text-foreground">
              Add{" "}
              <strong>
                {usd(Math.round((upsell.at - quote.amountUsd) * 100) / 100)}
              </strong>{" "}
              more to unlock a <strong>{upsell.pct}% bonus</strong>{" "}
              <span className="text-muted-foreground">
                ({num(quoteTopup(upsell.at).bonusCredits)} free credits at{" "}
                {usd(upsell.at)})
              </span>
            </p>
            <button
              type="button"
              onClick={() => setInput(String(upsell.at))}
              className="ml-auto shrink-0 rounded-sm bg-violet-100 px-2 py-1 text-[11px] font-medium text-violet-700 hover:bg-violet-200 dark:bg-violet-500/20 dark:text-violet-300 cursor-pointer"
            >
              Use {usd(upsell.at)}
            </button>
          </div>
        )}
      </div>

      {/* Order summary */}
      <aside className="flex flex-col rounded-xl border border-neutral-300 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-950 lg:sticky lg:top-4 lg:self-start">
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Order summary
        </h3>

        <div className="mt-3">
          <div className="text-3xl font-semibold tracking-tight text-foreground">
            {quote ? inr(quote.amountInr) : "—"}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {quote
              ? `${usd(quote.amountUsd)} at ${inr(INR_PER_USD)} / $1`
              : "Pick an amount"}
          </p>
        </div>

        <dl className="mt-5 space-y-2.5 text-xs">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Credits</dt>
            <dd className="font-medium text-foreground">
              {quote ? num(quote.baseCredits) : "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">
              Bonus{quote && quote.bonusPct > 0 ? ` (${quote.bonusPct}%)` : ""}
            </dt>
            <dd
              className={
                quote?.bonusCredits
                  ? "font-medium text-violet-600 dark:text-violet-400"
                  : "text-muted-foreground"
              }
            >
              {quote
                ? quote.bonusCredits
                  ? `+${num(quote.bonusCredits)}`
                  : "—"
                : "—"}
            </dd>
          </div>
          <div className="border-t border-dashed border-neutral-300 pt-2.5 dark:border-neutral-800">
            <div className="flex items-baseline justify-between">
              <dt className="font-medium text-foreground">You receive</dt>
              <dd className="text-base font-semibold text-foreground">
                {quote ? `${num(quote.totalCredits)} credits` : "—"}
              </dd>
            </div>
            {quote && (
              <p className="mt-1 text-right text-[11px] text-muted-foreground">
                New balance {num(currentCredits + quote.totalCredits)} credits
              </p>
            )}
          </div>
        </dl>

        {lastAdded !== null && (
          <div className="mt-4 flex items-center gap-2 rounded-sm border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">
            <CheckCircle2 className="size-4" />
            {num(lastAdded)} credits added
          </div>
        )}

        <button
          type="button"
          onClick={pay}
          disabled={!quote || paying}
          className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#0f2557] text-sm font-medium text-white shadow-sm transition hover:bg-[#13306f] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 cursor-pointer"
        >
          {paying ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Lock className="size-3.5" />
          )}
          {paying
            ? "Waiting for payment…"
            : quote
              ? `Pay ${inr(quote.amountInr)}`
              : "Pay"}
        </button>

        <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
          <ShieldCheck className="size-3.5" />
          Payments secured by Razorpay · cards, UPI, netbanking
        </p>
      </aside>
    </div>
  );
}
