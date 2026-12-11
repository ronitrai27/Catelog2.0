import { z } from "zod";
import { chefAuth } from "@/chef/gate";
import { getChefGraph } from "@/chef/graph";
import { compactionDue, compactionRunning, isSummarizing } from "@/chef/context/compact";

export const maxDuration = 60;

/**
 * UI only: tells the browser whether this chat's background compaction is writing its summary, so it can show a small
 * "compacting" chip. Nothing is saved or sent to the agent. It waits server-side instead of the browser polling.
 * Status comes from Redis as well as this process, so it is right even when the compaction runs on another instance.
 *   ?phase=start  answers false at once when no compaction is due; otherwise waits until the summary starts
 *                 (false early if the run ends with nothing to do, or after 45s: the graph can take ~30s to finish
 *                 saving after the answer, and compaction only starts then)
 *   ?phase=end    waits until the summary is done (at most 50s)
 */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function GET(req: Request, { params }: { params: Promise<{ chatId: string }> }) {
  const { chatId } = await params;
  if (!z.string().uuid().safeParse(chatId).success) return Response.json({ error: "Bad request" }, { status: 400 });
  const gate = await chefAuth();
  if (!gate.ok) return gate.response;
  const threadId = `${gate.userId}:${chatId}`;
  const phase = new URL(req.url).searchParams.get("phase") === "end" ? "end" : "start";

  if (phase === "start") {
    if (await isSummarizing(threadId)) return Response.json({ running: true });
    // most turns have nothing to compact: answer now instead of holding the request open
    if (!(await compactionRunning(threadId))) {
      const due = await getChefGraph()
        .then((g) => g.getState({ configurable: { thread_id: threadId } }))
        .then((s) => compactionDue(s.values as { turnCount?: number; compactedAtTurn?: number }))
        .catch(() => true); // unsure: wait as before
      if (!due) return Response.json({ running: false, due: false });
    }
    const until = Date.now() + 45_000;
    let sawRun = false;
    while (Date.now() < until && !req.signal.aborted) {
      if (await isSummarizing(threadId)) return Response.json({ running: true });
      if (await compactionRunning(threadId)) sawRun = true;
      else if (sawRun) break; // the run came and went without summarising: nothing was due
      await sleep(400);
    }
    return Response.json({ running: false });
  }

  const until = Date.now() + 50_000;
  while ((await isSummarizing(threadId)) && Date.now() < until && !req.signal.aborted) await sleep(400);
  const running = await isSummarizing(threadId);
  if (running) return Response.json({ running });
  // done: hand back the summary the agent now reads, so the chat can show what was kept
  const values = await getChefGraph()
    .then((g) => g.getState({ configurable: { thread_id: threadId } }))
    .then((st) => st.values as { summary?: string; compactedAtTurn?: number })
    .catch(() => null);
  return Response.json({ running: false, summary: values?.summary ?? "", compactedAtTurn: values?.compactedAtTurn ?? 0 });
}
