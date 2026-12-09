import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";

const MAX_TEXT = 20_000;
const MAX_TRACE = 400_000;

/**
 * Thumbs up/down on a chef reply. The browser calls it fire-and-forget; the snapshot (reply, the user message before
 * it, that turn's trace) is taken here from chat_messages, so the client only sends ids. `vote: null` removes the vote.
 * `replyText` is a fallback for the rare click that lands before the reply itself has been saved.
 */
export const vote = mutation({
  args: {
    chatId: v.string(),
    messageId: v.string(),
    vote: v.union(v.literal("up"), v.literal("down"), v.null()),
    replyText: v.optional(v.string()),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in first." });
    const userId = identity.subject;

    const existing = await ctx.db
      .query("chef_feedback")
      .withIndex("by_user_message", (q) => q.eq("userId", userId).eq("messageId", args.messageId))
      .first();
    if (args.vote === null) {
      if (existing) await ctx.db.delete(existing._id);
      return { stored: false };
    }

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, { vote: args.vote, updatedAt: now, ...(args.comment ? { comment: args.comment.slice(0, 2000) } : {}) });
      return { stored: true };
    }

    const reply = await ctx.db
      .query("chat_messages")
      .withIndex("by_chat_message", (q) => q.eq("chatId", args.chatId).eq("messageId", args.messageId))
      .first();
    if (reply && reply.userId !== userId) throw new ConvexError({ code: "NOT_FOUND", message: "Message not found." });

    // the user message that asked for this reply: the newest user message before it
    const before = reply
      ? await ctx.db
          .query("chat_messages")
          .withIndex("by_chat_order", (q) => q.eq("chatId", args.chatId).lte("createdAt", reply.createdAt))
          .order("desc")
          .take(50)
      : [];
    const asked = before.find((m) => m.role === "user" && m.userId === userId);

    await ctx.db.insert("chef_feedback", {
      chatId: args.chatId,
      userId,
      messageId: args.messageId,
      vote: args.vote,
      replyText: (reply?.text ?? args.replyText ?? "").slice(0, MAX_TEXT),
      userMessageId: asked?.messageId,
      userText: asked?.text.slice(0, MAX_TEXT),
      trace: asked?.meta?.slice(0, MAX_TRACE),
      langsmithThreadId: args.chatId,
      ...(args.comment ? { comment: args.comment.slice(0, 2000) } : {}),
      createdAt: now,
      updatedAt: now,
    });
    return { stored: true };
  },
});

/** This user's votes in one chat (messageId -> vote), so the thumbs show their saved state after a reload. */
export const forChat = query({
  args: { chatId: v.string() },
  handler: async (ctx, { chatId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return {};
    const rows = await ctx.db
      .query("chef_feedback")
      .withIndex("by_chat", (q) => q.eq("chatId", chatId))
      .take(500);
    const out: Record<string, "up" | "down"> = {};
    for (const r of rows) if (r.userId === identity.subject) out[r.messageId] = r.vote;
    return out;
  },
});
