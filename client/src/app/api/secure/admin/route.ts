import { after } from "next/server";
import { z } from "zod";
import { getAdmin } from "@/chef/admin/access";
import { auditPage, clearStatsCache, saveBudget, stats } from "@/chef/admin/queries";
import { Recorder } from "@/chef/audit/recorder";
import { clearBudgetCache } from "@/chef/budget";

export const maxDuration = 60;

/** Data for /secure/admin. Anyone who is not an admin gets the same 404 as a route that does not exist. */
const notFound = () => new Response("Not found", { status: 404 });
const noStore = { "Cache-Control": "no-store" };

const failed = (e: unknown) => {
  console.error("[chef:admin]", e instanceof Error ? e.message : e);
  return Response.json({ error: "Couldn't read the data. Check the database." }, { status: 500, headers: noStore });
};

export async function GET(req: Request) {
  if (!(await getAdmin())) return notFound();
  const url = new URL(req.url);
  try {
    if (url.searchParams.get("view") === "audit") {
      const get = (k: string) => url.searchParams.get(k)?.slice(0, 200) || undefined;
      return Response.json(await auditPage({ before: get("before"), kind: get("kind"), user: get("user") }), { headers: noStore });
    }
    return Response.json(await stats(), { headers: noStore });
  } catch (e) {
    return failed(e);
  }
}

const BudgetBody = z.object({
  userId: z.string().min(1).max(128),
  dailyTokens: z.number().int().min(0).max(1_000_000_000).nullable(),
  enforce: z.boolean().optional(),
});

export async function POST(req: Request) {
  const admin = await getAdmin();
  if (!admin) return notFound();
  // a change must come from this site's own page, not from a link or form elsewhere
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host") || !req.headers.get("content-type")?.includes("application/json")) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const body = BudgetBody.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    await saveBudget(body.data.userId, body.data.dailyTokens, body.data.enforce, admin.email);
  } catch (e) {
    return failed(e);
  }
  clearBudgetCache();
  clearStatsCache();
  const audit = new Recorder();
  audit.userId = admin.userId;
  audit.event("admin_budget", { ...body.data });
  after(() => audit.flush());
  return Response.json({ ok: true }, { headers: noStore });
}
