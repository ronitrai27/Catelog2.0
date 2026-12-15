import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

/**
 * Daily removal of rows nobody needs any more. Never touched here: chats, runs, run outputs, wallet, revenue,
 * reviews and analytics.
 *  - run_events: the live step-by-step feed of a run. Its result and cost live in their own tables.
 *  - mcp_run_requests: approval requests that were answered or expired.
 */
const KEEP_DAYS = 30;
const DAY_MS = 86_400_000;
/** Rows per transaction: event rows can be large, so this stays far below Convex's read limits. */
const BATCH = 200;

export const purgeOld = internalMutation({
  args: { table: v.optional(v.union(v.literal("run_events"), v.literal("mcp_run_requests"))) },
  handler: async (ctx, { table = "run_events" }) => {
    const cutoff = Date.now() - KEEP_DAYS * DAY_MS;
    const rows = await ctx.db
      .query(table)
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", cutoff))
      .take(BATCH);
    for (const r of rows) await ctx.db.delete(r._id);
    // the next batch runs in its own transaction, one table after the other
    if (rows.length === BATCH) await ctx.scheduler.runAfter(0, internal.cleanup.purgeOld, { table });
    else if (table === "run_events") await ctx.scheduler.runAfter(0, internal.cleanup.purgeOld, { table: "mcp_run_requests" });
    return { table, deleted: rows.length };
  },
});
