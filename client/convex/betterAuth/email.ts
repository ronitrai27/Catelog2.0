// Transactional email via Resend (plain fetch — works inside Convex HTTP actions).
const RESEND_URL = "https://api.resend.com/emails";

export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  reply_to?: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    // Fail loudly so the UI can tell the user instead of waiting for a mail that never comes.
    throw new Error("Email is not configured (RESEND_API_KEY missing on the Convex deployment).");
  }
  const from = process.env.EMAIL_FROM || "Catelog <noreply@wekraft.xyz>";
  const res = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, ...opts }),
  });
  if (!res.ok) {
    const detail = await res.text();
    console.error("[email] Resend failed", res.status, detail);
    throw new Error(`Could not send email (Resend ${res.status}).`);
  }
}

const layout = (title: string, body: string, cta: string, url: string) => `
<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:auto;padding:24px">
  <h2 style="margin:0 0 12px">${title}</h2>
  <p style="color:#444;line-height:1.5">${body}</p>
  <p style="margin:24px 0"><a href="${url}" style="background:#111;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${cta}</a></p>
  <p style="color:#888;font-size:12px">If the button doesn't work, paste this link into your browser:<br>${url}</p>
</div>`;

export const verificationEmail = (name: string | undefined, url: string) => ({
  subject: "Verify your Catelog email",
  html: layout(
    "Verify your email",
    `Hi ${name || "there"}, confirm your email address to finish setting up your Catelog account.`,
    "Verify email",
    url,
  ),
});

export const resetPasswordEmail = (name: string | undefined, url: string) => ({
  subject: "Reset your Catelog password",
  html: layout(
    "Reset your password",
    `Hi ${name || "there"}, we received a request to reset your password. This link expires in 1 hour. If it wasn't you, ignore this email.`,
    "Reset password",
    url,
  ),
});

export const otpEmail = (otp: string, type: string) => {
  const title =
    type === "forget-password" ? "Reset your password" : "Verify your email";
  return {
    subject: `${otp} is your Catelog verification code`,
    html: `
<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:auto;padding:24px">
  <h2 style="margin:0 0 12px">${title}</h2>
  <p style="color:#444;line-height:1.5">Enter this code in Catelog to continue. It expires in 10 minutes.</p>
  <p style="margin:24px 0;font-size:32px;letter-spacing:10px;font-weight:700;font-family:ui-monospace,Menlo,monospace;color:#111">${otp}</p>
  <p style="color:#888;font-size:12px">If you didn't request this, you can ignore this email. Always use the most recent code.</p>
</div>`,
    text: `Your Catelog verification code is ${otp}. It expires in 10 minutes.`,
  };
};
