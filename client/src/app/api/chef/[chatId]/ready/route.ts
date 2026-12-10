import { z } from "zod";
import { chefAuth } from "@/chef/gate";
import { CFG } from "@/chef/config";
import { waitUntilSaved } from "@/chef/turns";

export const maxDuration = 60;

/**
 * UI only: answers true once the chef has finished saving this chat's last turn, so the browser can re-enable Send.
 * It holds the request open until then (at most CHEF_READY_WAIT_MS, then answers false and the browser asks again),
 * so the browser runs no timer and nothing here polls. Answers true at once when nothing is saving.
 */
export async function GET(req: Request, { params }: { params: Promise<{ chatId: string }> }) {
  const { chatId } = await params;
  if (!z.string().uuid().safeParse(chatId).success) return Response.json({ error: "Bad request" }, { status: 400 });
  const gate = await chefAuth();
  if (!gate.ok) return gate.response;
  const ready = await waitUntilSaved(`${gate.userId}:${chatId}`, CFG.readyWaitMs, req.signal);
  return Response.json({ ready });
}
