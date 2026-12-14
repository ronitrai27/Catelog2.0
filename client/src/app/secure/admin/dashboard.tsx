"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AuditItem, AuditPage, Stats, UserRow } from "@/chef/admin/queries";

const API = "/api/secure/admin";
const ORANGE = "#f4570c";

const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const full = (n: number) => Math.round(n).toLocaleString("en");
const usd = (n: number) => `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`;
const secs = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)}s`);
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

const card = "rounded-2xl border border-neutral-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]";
const th = "px-2 py-2 text-left text-[11px] font-medium text-neutral-400";
const td = "border-t border-neutral-100 px-2 py-2.5 align-top text-[13px]";
const btn = "rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50";
const input = "rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-[13px] outline-none focus:border-neutral-400";

function Card({ title, note, className = "", children }: { title: string; note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`${card} ${className}`}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium">{title}</h2>
        {note && <span className="text-xs text-neutral-400">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values, 1e-9);
  const points = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 100},${28 - (v / max) * 24}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" className="h-8 w-24" preserveAspectRatio="none" aria-hidden>
      <polyline points={points} fill="none" stroke="#737373" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Stat({ label, value, sub, spark }: { label: string; value: string; sub: string; spark?: number[] }) {
  return (
    <section className={card}>
      <div className="text-xs text-neutral-500">{label}</div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="text-3xl font-semibold tracking-tight tabular-nums">{value}</div>
        {spark && <Spark values={spark} />}
      </div>
      <div className="mt-1 text-xs text-neutral-400">{sub}</div>
    </section>
  );
}

async function saveBudget(body: { userId: string; dailyTokens: number | null; enforce?: boolean }) {
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't save");
}

function BudgetCard({ budget, onSaved }: { budget: Stats["budget"]; onSaved: () => void }) {
  const [value, setValue] = useState(String(budget.daily));
  const [enforce, setEnforce] = useState(budget.enforce);
  const [state, setState] = useState("");
  const save = async () => {
    setState("Saving…");
    try {
      await saveBudget({ userId: "*", dailyTokens: Number(value), enforce });
      setState("Saved");
      onSaved();
    } catch (e) {
      setState(e instanceof Error ? e.message : "Couldn't save");
    }
  };
  return (
    <Card title="Budget for everyone" note={`${budget.blocked24h} messages refused in 24h`}>
      <label className="block text-xs text-neutral-500" htmlFor="daily">
        Tokens per user in 24 hours
      </label>
      <div className="mt-1 flex items-center gap-2">
        <input id="daily" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} className={`${input} w-36 tabular-nums`} />
        <button type="button" onClick={save} disabled={!value} className="rounded-full bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50">
          Save
        </button>
        <span className="text-xs text-neutral-400" role="status">{state}</span>
      </div>
      <label className="mt-3 flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={enforce} onChange={(e) => setEnforce(e.target.checked)} className="size-4 accent-orange-600" />
        Block a user once they reach it
      </label>
      <p className="mt-3 text-xs leading-relaxed text-neutral-400">
        A message is refused when the user has used this many tokens in the last 24 hours. Also limited to 5 messages a minute.
      </p>
    </Card>
  );
}

function UserBudget({ user, daily, onSaved }: { user: UserRow; daily: number; onSaved: () => void }) {
  const [value, setValue] = useState(user.budget === null ? "" : String(user.budget));
  const [busy, setBusy] = useState(false);
  const changed = value !== (user.budget === null ? "" : String(user.budget));
  return (
    <div className="flex items-center gap-1.5">
      <input
        aria-label={`Budget for ${user.email ?? user.user_id}`}
        inputMode="numeric"
        placeholder={compact(daily)}
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
        className={`${input} w-24 py-1 tabular-nums`}
      />
      {changed && (
        <button
          type="button"
          disabled={busy}
          className={btn}
          onClick={async () => {
            setBusy(true);
            try {
              await saveBudget({ userId: user.user_id, dailyTokens: value === "" ? null : Number(value) });
              onSaved();
            } finally {
              setBusy(false);
            }
          }}
        >
          Save
        </button>
      )}
    </div>
  );
}

/** One line that says what happened, from the row's data. */
function summary(r: AuditItem): string {
  const d = r.data as Record<string, any>;
  if (r.kind === "request") return d.text ?? d.kind ?? "";
  if (r.kind === "turn") return `${d.status} · ${secs(d.ms ?? null)} · ${d.reply ?? ""}`;
  if (r.kind === "guard") return `${d.blocked ? "blocked" : "allowed"} · ${d.reason ?? ""}`;
  if (r.kind === "tool") return `${d.name} · ${d.status}`;
  if (r.kind === "budget_blocked") return `${full(d.used)} used of ${full(d.limit)}`;
  return JSON.stringify(d);
}

const KINDS = ["request", "turn", "guard", "tool", "approval", "proposal", "mode", "compaction", "rejected", "budget_blocked", "clear_all", "admin_budget", "admin_view"];

function AuditLog({ refresh }: { refresh: number }) {
  const [kind, setKind] = useState("");
  const [user, setUser] = useState("");
  const [page, setPage] = useState<AuditPage>({ rows: [], next: null });
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (before?: string) => {
      setLoading(true);
      const q = new URLSearchParams({ view: "audit", ...(kind && { kind }), ...(user && { user }), ...(before && { before }) });
      const next = (await fetch(`${API}?${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as AuditPage | null;
      if (next) setPage((old) => (before ? { rows: [...old.rows, ...next.rows], next: next.next } : next));
      setLoading(false);
    },
    [kind, user],
  );
  useEffect(() => {
    void load();
  }, [load, refresh]);

  return (
    <Card title="Audit log" note="newest first · 50 at a time · cannot be edited">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <select aria-label="Filter by kind" value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
          <option value="">All kinds</option>
          {KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        {user && (
          <button type="button" className={btn} onClick={() => setUser("")}>
            One user only ✕
          </button>
        )}
      </div>
      <div className="max-h-[480px] overflow-auto">
        <table className="w-full min-w-[640px] border-collapse">
          <thead className="sticky top-0 bg-white">
            <tr>
              <th className={th}>Time</th>
              <th className={th}>User</th>
              <th className={th}>Kind</th>
              <th className={th}>What happened</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((r) => (
              <tr key={r.id} className="hover:bg-orange-50/40">
                <td className={`${td} whitespace-nowrap text-neutral-500 tabular-nums`}>{when(r.at)}</td>
                <td className={td}>
                  <button type="button" className="max-w-40 truncate text-left hover:underline" title="Show only this user" onClick={() => setUser(r.user_id)}>
                    {r.email ?? `${r.user_id.slice(0, 10)}…`}
                  </button>
                </td>
                <td className={td}>
                  <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[11px] font-medium">{r.kind}</span>
                </td>
                <td className={`${td} w-full`}>
                  <button type="button" className="line-clamp-2 text-left" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    {summary(r)}
                  </button>
                  {open === r.id && <pre className="mt-2 max-h-60 max-w-xl overflow-auto rounded-lg bg-neutral-50 p-3 text-[11px] whitespace-pre-wrap">{JSON.stringify(r.data, null, 2)}</pre>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!page.rows.length && <p className="py-6 text-center text-xs text-neutral-400">{loading ? "Loading…" : "No rows yet."}</p>}
      </div>
      {page.next && (
        <button type="button" className={`${btn} mt-3`} disabled={loading} onClick={() => void load(page.next ?? undefined)}>
          Load older
        </button>
      )}
    </Card>
  );
}

export function Dashboard({ email }: { email: string }) {
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    void fetch(API)
      .then(async (r) => {
        if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${r.status}`);
        return r.json() as Promise<Stats>;
      })
      .then((d) => {
        if (live) {
          setData(d);
          setError("");
        }
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "Couldn't load"));
    return () => {
      live = false;
    };
  }, [refresh]);

  const d = data;
  return (
    <main className="h-dvh w-full overflow-y-auto bg-[#f5f5f4] px-4 py-6 text-neutral-900 [color-scheme:light] sm:px-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="mb-3 inline-flex gap-2 rounded-full bg-white px-3 py-1 text-xs text-neutral-400">
              Admin <span>/</span> <span className="font-medium text-neutral-900">Chef</span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight">Analytics</h1>
            <p className="mt-1 text-sm text-neutral-500">Usage, cost, speed and audit for the Chef agent · signed in as {email}</p>
          </div>
          <button type="button" onClick={reload} className={`${btn} inline-flex items-center gap-1.5`}>
            <RefreshCw className="size-3.5" /> Refresh
          </button>
        </header>

        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {!d ? (
          !error && <p className="py-20 text-center text-sm text-neutral-400">Loading…</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Messages · 7 days" value={full(d.latency.turns)} sub={`${d.latency.failed} failed · ${d.latency.stopped} stopped · ${d.latency.blocked} blocked`} spark={d.days.map((x) => x.turns)} />
              <Stat label="Cost · last 24h" value={usd(d.today.cost)} sub={`about ${usd(d.today.cost * 30)} a month at this rate`} spark={d.days.map((x) => x.cost)} />
              <Stat label="Tokens · last 24h" value={compact(d.today.tokens)} sub={`${d.today.users} users · ${d.today.input ? Math.round((d.today.cached / d.today.input) * 100) : 0}% of input cached`} spark={d.days.map((x) => x.tokens)} />
              <Stat label="Typical reply · 7 days" value={secs(d.latency.p50)} sub={`first word ${secs(d.latency.first_p50)} · 95% under ${secs(d.latency.p95)}`} />
            </div>

            <div className="grid gap-3 lg:grid-cols-3">
              <Card title="Cost per day" note="14 days, UTC" className="lg:col-span-2">
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={d.days} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                      <defs>
                        <linearGradient id="cost" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={ORANGE} stopOpacity={0.22} />
                          <stop offset="100%" stopColor={ORANGE} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="#f0f0f0" />
                      <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} stroke="#a3a3a3" />
                      <YAxis tickLine={false} axisLine={false} fontSize={11} stroke="#a3a3a3" width={56} tickFormatter={(v: number) => `$${v.toFixed(v < 1 ? 3 : 2)}`} />
                      <Tooltip formatter={(v) => [usd(Number(v)), "Cost"]} />
                      <Area type="monotone" dataKey="cost" stroke={ORANGE} strokeWidth={2} fill="url(#cost)" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <BudgetCard key={`${d.budget.daily}-${d.budget.enforce}`} budget={d.budget} onSaved={reload} />
            </div>

            <div className="grid gap-3 lg:grid-cols-3">
              <Card title="Cost by model" note={`last 24h · ${d.today.calls ? Math.round((d.today.estimated / d.today.calls) * 100) : 0}% of calls estimated`} className="lg:col-span-2">
                <div className="overflow-auto">
                  <table className="w-full min-w-[480px] border-collapse">
                    <thead>
                      <tr>{["Model", "Calls", "Input", "Cached", "Output", "Avg time", "Cost"].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {d.models.map((m) => (
                        <tr key={m.model}>
                          <td className={`${td} font-medium`}>{m.model}</td>
                          <td className={td}>{full(m.calls)}</td>
                          <td className={td}>{compact(m.input)}</td>
                          <td className={td}>{compact(m.cached)}</td>
                          <td className={td}>{compact(m.output)}</td>
                          <td className={td}>{secs(m.avg_ms)}</td>
                          <td className={`${td} font-medium tabular-nums`}>{usd(m.cost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
              <Card title="Reply time" note="7 days, all users">
                <dl className="space-y-2 text-[13px]">
                  {(
                    [
                      ["Average", secs(d.latency.avg)],
                      ["Average after start-up", secs(d.latency.warm_avg)],
                      [`Cold starts (${d.latency.cold_turns})`, secs(d.latency.cold_avg)],
                      ["First word, average", secs(d.latency.first_avg)],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3">
                      <dt className="text-neutral-500">{k}</dt>
                      <dd className="font-medium tabular-nums">{v}</dd>
                    </div>
                  ))}
                  {d.routes.map((r) => (
                    <div key={r.route} className="flex justify-between gap-3 border-t border-neutral-100 pt-2">
                      <dt className="text-neutral-500">{r.route === "instant" ? "Chit-chat" : r.route === "heavy" ? "Agent tasks" : "Other"} ({r.turns})</dt>
                      <dd className="font-medium tabular-nums">{secs(r.p50)} typical</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            </div>

            <Card title="Who uses the most tokens" note="top 20 · 7 days · leave a budget empty to use the default">
              <div className="overflow-auto">
                <table className="w-full min-w-[640px] border-collapse">
                  <thead>
                    <tr>{["User", "Tokens", "Cost", "Messages", "Used in 24h", "Own budget"].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {d.users.map((u) => {
                      const limit = u.budget ?? d.budget.daily;
                      const share = limit ? Math.min(100, (u.today / limit) * 100) : 100;
                      return (
                        <tr key={u.user_id}>
                          <td className={`${td} font-medium`}>{u.email ?? `${u.user_id.slice(0, 16)}…`}</td>
                          <td className={`${td} tabular-nums`}>{full(u.tokens)}</td>
                          <td className={`${td} tabular-nums`}>{usd(u.cost)}</td>
                          <td className={td}>{full(u.turns)}</td>
                          <td className={td}>
                            <div className="tabular-nums">{compact(u.today)} of {compact(limit)}</div>
                            <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-neutral-100">
                              <div className="h-full rounded-full" style={{ width: `${share}%`, background: share >= 80 ? ORANGE : "#a3a3a3" }} />
                            </div>
                          </td>
                          <td className={td}>
                            <UserBudget key={`${u.user_id}-${u.budget}`} user={u} daily={d.budget.daily} onSaved={reload} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            <AuditLog refresh={refresh} />

            <p className="pb-4 text-xs text-neutral-400">
              Storage: {d.storage.map((s) => `${s.name} ${full(s.rows)}${s.rows >= 100000 ? "+" : ""} rows, ${(s.bytes / 1024 / 1024).toFixed(1)} MB`).join(" · ")}
            </p>
          </>
        )}
      </div>
    </main>
  );
}
