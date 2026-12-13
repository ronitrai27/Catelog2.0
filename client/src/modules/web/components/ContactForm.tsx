"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { api } from "../../../../convex/_generated/api";

const FIELD =
  "w-full rounded-lg border border-neutral-200 bg-neutral-50 px-3.5 text-sm focus:bg-white text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-neutral-900 focus:ring-2 focus:ring-neutral-900/10";

export default function ContactForm() {
  const send = useMutation(api.contact.send);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [trap, setTrap] = useState(""); // hidden field: only bots fill it
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (trap) return setState("sent");
    setState("sending");
    try {
      await send({ email, message });
      setState("sent");
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : "Couldn't send your message. Please try again.");
      setState("idle");
    }
  };

  if (state === "sent") {
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-10 text-center">
        <span className="flex size-10 items-center justify-center rounded-full bg-neutral-900 text-white">
          <Check className="size-5" />
        </span>
        <p className="text-base font-medium text-neutral-900">Message sent</p>
        <p className="text-sm text-neutral-500">Rox will reply to {email || "you"}.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-neutral-900">Send a message</h2>
        <p className="mt-1 text-sm text-neutral-500">I usually reply by email.</p>
      </div>
      <label className="block space-y-1.5">
        <span className="text-[13px] font-medium text-neutral-900">Email address</span>
        <input type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className={`${FIELD} h-11`} />
      </label>
      <label className="block space-y-1.5">
        <span className="flex items-baseline justify-between text-[13px] font-medium text-neutral-900">
          Message
          <span className="font-normal tabular-nums text-neutral-400">{message.length}/3000</span>
        </span>
        <textarea required minLength={10} maxLength={3000} rows={6} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What would you like to tell me?" className={`${FIELD} resize-none py-3`} />
      </label>
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={(e) => setTrap(e.target.value)} name="website" className="hidden" />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={state === "sending"} className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-neutral-900 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:cursor-wait disabled:opacity-60">
        {state === "sending" ? <Loader2 className="size-4 animate-spin" /> : <>Send message <ArrowRight className="size-4" /></>}
      </button>
    </form>
  );
}
