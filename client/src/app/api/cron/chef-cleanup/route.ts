import { timingSafeEqual } from "node:crypto";
import { cleanCheckpoints } from "@/chef/cleanup";
import { getChefGraphInfo } from "@/chef/graph";

export const maxDuration = 300;

/** Compares without leaking, through timing, how much of the secret was right. */
function allowed(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // not configured: closed, never open to everyone
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** Daily job (vercel.json, or any scheduler that sends `Authorization: Bearer $CRON_SECRET`). See chef/cleanup.ts. */
export async function GET(req: Request) {
  if (!allowed(req)) return Response.json({ error: "Not allowed" }, { status: 401 });
  try {
    const { pool } = await getChefGraphInfo();
    if (!pool) return Response.json({ error: "No Postgres" }, { status: 503 });
    const result = await cleanCheckpoints(pool);
    console.log("[chef:cleanup]", JSON.stringify(result));
    return Response.json({ ok: true, ...result });
  } catch (e) {
    console.error("[chef:cleanup] failed:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Cleanup failed" }, { status: 500 });
  }
}
