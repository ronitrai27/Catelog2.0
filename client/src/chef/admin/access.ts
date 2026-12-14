import { verifySessionToken } from "../session";
import { getToken } from "@/lib/auth-server";

/**
 * Who may see the admin page: a signed-in user (signature checked) whose verified email is in ADMIN_EMAILS, or whose
 * id is in ADMIN_USER_IDS. With neither set, nobody. The unlisted URL is not the protection; this is.
 */
export type Admin = { userId: string; email: string };

const list = (v: string | undefined) => (v ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

export async function getAdmin(): Promise<Admin | null> {
  const token = await getToken();
  const session = token ? await verifySessionToken(token).catch(() => null) : null;
  if (!session) return null;
  const byId = list(process.env.ADMIN_USER_IDS).includes(session.userId.toLowerCase());
  const byEmail = !!session.email && session.emailVerified === true && list(process.env.ADMIN_EMAILS).includes(session.email.toLowerCase());
  return byId || byEmail ? { userId: session.userId, email: session.email ?? session.userId } : null;
}
