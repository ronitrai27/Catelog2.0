import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { sendEmail } from "./betterAuth/email";
import { hashToken } from "./mcpRuns";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Emails the user an "Approve" link for a pending MCP run. The link only opens a page: nothing is approved until the
 * button there is pressed, so mail scanners that follow links can't spend credits.
 */
export const send = internalAction({
  args: { requestId: v.id("mcp_run_requests") },
  handler: async (ctx, { requestId }) => {
    const info = await ctx.runQuery(internal.mcpRuns.forEmail, { requestId });
    if (!info) return;
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    await ctx.runMutation(internal.mcpRuns.setEmailToken, { requestId, hash: await hashToken(token) });

    const site = (process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
    // The token sits after "#", so it never reaches server logs
    const url = `${site}/approve#${token}`;
    const who = info.clientName ?? "Your AI assistant";
    const cost = `${info.holdCredits} credits ($${(info.holdCredits / 100).toFixed(2)})`;
    try {
      await sendEmail({
        to: info.email,
        subject: `Approve a run: ${info.agentName} (up to ${cost})`,
        text: `${who} wants to run ${info.agentName} for up to ${cost}.\nReview and approve (expires in 10 minutes): ${url}\nIf you don't recognise this, ignore the email: nothing runs without your approval.`,
        html: `
<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
  <p style="margin:0 0 20px;font-size:20px;font-weight:700"><img src="${site}/icon-192.png" alt="" width="32" height="32" style="vertical-align:middle;margin-right:8px">Catelog</p>
  <h2 style="margin:0 0 12px;font-size:20px">A run is waiting for your approval</h2>
  <p style="color:#444;line-height:1.6"><b>${escapeHtml(who)}</b> wants to run <b>${escapeHtml(info.agentName)}</b> for up to <b>${cost}</b>.</p>
  <p style="margin:24px 0"><a href="${url}" style="display:inline-block;background:#111;color:#fff;padding:13px 28px;border-radius:10px;text-decoration:none;font-weight:600">Review and approve</a></p>
  <p style="color:#888;font-size:12px;line-height:1.6">The link expires in 10 minutes. Don't forward it: anyone with it can approve this run. If you don't recognise the request, ignore this email and nothing will run.</p>
</div>`,
      });
    } catch (err) {
      console.error("mcpApprovalEmail.send failed", err);
    }
  },
});
