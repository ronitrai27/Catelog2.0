import { ConvexError, v } from "convex/values";
import { internalAction, mutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { sendEmail } from "./betterAuth/email";

/** Messages from the public contact page. Saved first, so none is lost when email is not set up. */

const HOUR = 3600_000;
const PER_SENDER = 3;
const PER_HOUR = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const send = mutation({
  args: { email: v.string(), message: v.string() },
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    const message = args.message.trim();
    if (email.length > 200 || !EMAIL_RE.test(email)) throw new ConvexError("Enter a valid email address.");
    if (message.length < 10 || message.length > 3000) throw new ConvexError("Write a message of 10 to 3000 characters.");
    // the form is public: cap each sender, and the whole form, per hour
    const recent = await ctx.db
      .query("contact_messages")
      .withIndex("by_created", (q) => q.gte("createdAt", Date.now() - HOUR))
      .take(PER_HOUR);
    if (recent.length >= PER_HOUR || recent.filter((m) => m.email === email).length >= PER_SENDER) {
      throw new ConvexError("Too many messages just now. Please try again in an hour.");
    }
    await ctx.db.insert("contact_messages", { email, message, createdAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.contact.notify, { email, message });
    return { ok: true };
  },
});

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Forwards the message to CONTACT_EMAIL (set on the Convex deployment). Without it the message is only stored. */
export const notify = internalAction({
  args: { email: v.string(), message: v.string() },
  handler: async (_ctx, { email, message }) => {
    const to = process.env.CONTACT_EMAIL;
    if (!to) return console.warn("[contact] CONTACT_EMAIL is not set: the message is saved in contact_messages only.");
    await sendEmail({
      to,
      reply_to: email,
      subject: `Catelog contact: ${email}`,
      text: `From: ${email}\n\n${message}`,
      html: `<p><b>From:</b> ${escape(email)}</p><p style="white-space:pre-wrap">${escape(message)}</p>`,
    });
  },
});
