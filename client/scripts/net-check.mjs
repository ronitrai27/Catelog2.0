// node scripts/net-check.mjs   (run in D:\catelog2.0\client). Prints timings only, never secrets.
import fs from "node:fs";
import dns from "node:dns/promises";
import net from "node:net";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const pg = require("pg");

const env = {};
for (const f of [".env.local", ".env"]) {
  if (!fs.existsSync(f)) continue;
  for (const l of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in env)) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const t0 = () => performance.now();
const ms = (s) => `${Math.round(performance.now() - s)}ms`;
const step = async (name, fn) => {
  const s = t0();
  try {
    const r = await fn();
    console.log(`OK    ${name}  ${ms(s)}${r ? "  " + r : ""}`);
  } catch (e) {
    console.log(`FAIL  ${name}  ${ms(s)}  ${e?.code ?? ""} ${e?.message ?? e}`);
  }
};

const url = env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL missing in .env.local");
const host = new URL(url).hostname;
console.log("node", process.version, "| host", host, "\n");

await step("DNS (all addresses)", async () => (await dns.lookup(host, { all: true })).map((a) => a.address).join(", "));
for (const family of [6, 4]) {
  await step(`TCP 5432 over IPv${family}`, () =>
    new Promise((res, rej) => {
      const sock = net.connect({ host, port: 5432, family, timeout: 8000 }, () => (sock.destroy(), res()));
      sock.on("timeout", () => (sock.destroy(), rej(new Error("timeout 8s"))));
      sock.on("error", rej);
    }),
  );
}

const mk = () => new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 15000, query_timeout: 15000 });
const pool = mk();
await step("pg connect + select 1 (cold)", async () => (await pool.query("select 1 as ok")).rows[0].ok);
await step("pg select 1 (warm)", async () => (await pool.query("select 1 as ok")).rows[0].ok);
await step("pg extension vector", async () => (await pool.query("select extname from pg_extension where extname='vector'")).rowCount + " row");
await step("pg agent_search count", async () => (await pool.query("select count(*)::int n from agent_search")).rows[0].n + " rows");
await step("pg agent_search missing task_embedding", async () => (await pool.query("select count(*)::int n from agent_search where task_embedding is null")).rows[0].n + " rows");
await step("pg checkpoints table", async () => (await pool.query("select count(*)::int n from checkpoints")).rows[0].n + " rows");
await pool.end().catch(() => {});

const convex = env.NEXT_PUBLIC_CONVEX_URL;
if (convex) await step("Convex reachable", async () => (await fetch(convex + "/version", { signal: AbortSignal.timeout(8000) })).status);
if (env.OPENAI_API_KEY)
  await step("OpenAI embeddings", async () => {
    const r = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: "text-embedding-3-small", input: "research agent" }),
      signal: AbortSignal.timeout(12000),
    });
    return r.status;
  });
console.log("\ndone");
