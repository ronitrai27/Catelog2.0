import { after } from "next/server";
import { Recorder } from "@/chef/audit/recorder";
import { forgetThreads } from "@/chef/forget";
import { chefAuth } from "@/chef/gate";
import { getChefGraphInfo } from "@/chef/graph";

export const maxDuration = 60;

/**
 * The browser calls this after "Clear all": the chats are already gone from Convex, and this drops the chef's memory
 * of them (its Postgres checkpoints). The audit record is separate and stays. Only ever the signed-in user's own.
 */
export async function POST(req: Request) {
  // a JSON content type cannot be sent cross-site without a preflight, which is never allowed
  if (!req.headers.get("content-type")?.includes("application/json")) return Response.json({ error: "Bad request" }, { status: 400 });
  const gate = await chefAuth();
  if (!gate.ok) return gate.response;
  const audit = new Recorder();
  audit.userId = gate.userId;
  try {
    const { pool } = await getChefGraphInfo();
    const threads = pool ? await forgetThreads(pool, gate.userId) : 0;
    audit.event("clear_all", { threads });
    return Response.json({ ok: true, threads });
  } catch (e) {
    console.error("[chef:forget] failed:", e instanceof Error ? e.message : e);
    audit.event("clear_all", { failed: true });
    return Response.json({ error: "Could not clear Chef's memory." }, { status: 500 });
  } finally {
    after(() => audit.flush());
  }
}
