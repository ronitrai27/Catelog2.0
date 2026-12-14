"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/../convex/_generated/api";

/** Opened from the approval email. No sign-in: the one-time token after "#" identifies the request. */
export default function ApprovePage() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setToken(window.location.hash.slice(1));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const request = useQuery(api.mcpRuns.byEmailToken, token ? { token } : "skip");
  const decide = useMutation(api.mcpRuns.decideByToken);
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  // The clock is only read in the browser: Next can't prerender Date.now()
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  async function answer(approve: boolean) {
    setBusy(approve ? "approve" : "deny");
    setError(null);
    try {
      const res = await decide({ token: token!, approve });
      if (!res.ok) setError(res.message ?? "Could not answer this request.");
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const loading = token === null || (token !== "" && request === undefined);
  const secondsLeft = request ? Math.max(0, Math.floor((request.expiresAt - now) / 1000)) : 0;
  const state = !request ? null : request.status === "pending" && secondsLeft === 0 ? "expired" : request.status;

  return (
    <main
      style={{ colorScheme: "light" }}
      className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-white p-4 sm:p-6"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=2000&q=80"
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-white via-white/70 to-white/10" />

      <div className="relative z-10 w-full max-w-md rounded-3xl border border-black/5 bg-white/95 p-6 text-center text-neutral-900 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.25)] sm:p-8">
        <Image src="/logo.svg" alt="Catelog" width={96} height={30} priority className="mx-auto mb-5 h-9 w-auto object-contain" />

        {loading ? (
          <p className="py-6 text-sm text-neutral-500">Loading request…</p>
        ) : !request ? (
          <Message title="Link not valid" text="Open the link from your latest Catelog email, or answer the request on the Approvals page." />
        ) : state === "approved" ? (
          <Message title="Run approved" text={`${request.agentName} has started. Your assistant will pick up the result. You can close this page.`} />
        ) : state === "denied" ? (
          <Message title="Run denied" text="Nothing was run and nothing was charged." />
        ) : state === "expired" ? (
          <Message title="Request expired" text="Nothing was charged. Ask your assistant to send the request again." />
        ) : state === "failed" ? (
          <Message title="Run could not start" text={error ?? "Nothing was charged. Check your wallet balance and try again."} />
        ) : (
          <>
            <h1 className="text-xl font-semibold tracking-tight">Approve this run?</h1>
            <p className="mt-1 text-sm text-neutral-500">Your AI assistant is asking to run an agent.</p>

            <dl className="mt-6 divide-y divide-neutral-200 rounded-2xl border border-neutral-200 text-left text-sm">
              <div className="flex items-start justify-between gap-4 p-4">
                <dt className="text-neutral-500">Agent</dt>
                <dd className="min-w-0 break-words text-right font-medium">{request.agentName}</dd>
              </div>
              <div className="flex items-start justify-between gap-4 p-4">
                <dt className="text-neutral-500">Maximum cost</dt>
                <dd className="text-right font-medium">
                  {request.holdCredits} credits (${(request.holdCredits / 100).toFixed(2)})
                </dd>
              </div>
              <div className="flex items-start justify-between gap-4 p-4">
                <dt className="text-neutral-500">Expires in</dt>
                <dd className="font-medium tabular-nums">
                  {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
                </dd>
              </div>
            </dl>

            <details className="mt-3 rounded-2xl border border-neutral-200 text-left text-sm">
              <summary className="cursor-pointer p-4 text-neutral-600">What will be sent to the agent</summary>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words border-t border-neutral-200 p-4 font-mono text-xs text-neutral-600">
                {request.inputPreview}
              </pre>
            </details>

            {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row">
              <button
                type="button"
                disabled={!!busy}
                onClick={() => answer(false)}
                className="h-12 w-full cursor-pointer rounded-xl border border-neutral-300 bg-white text-sm font-medium text-neutral-800 transition hover:bg-neutral-100 disabled:opacity-60"
              >
                {busy === "deny" ? "Denying…" : "Deny"}
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => answer(true)}
                className="h-12 w-full cursor-pointer rounded-xl bg-neutral-900 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:opacity-60"
              >
                {busy === "approve" ? "Approving…" : "Approve"}
              </button>
            </div>
            <p className="mt-4 text-xs text-neutral-400">You are only charged if the run succeeds.</p>
          </>
        )}
      </div>
    </main>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="py-4">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-neutral-500">{text}</p>
    </div>
  );
}
