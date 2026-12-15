import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Purge expired rate-limit sliding windows every 5 minutes
crons.interval(
  "cleanup-rate-windows",
  { minutes: 5 },
  internal.apiKeys.cleanupRateWindows,
);

// Abort runs past their agent's max timeout (dead worker / lost workflow)
crons.interval("reap-stale-runs", { minutes: 1 }, internal.runs.reapStale);

// Safety net for pipelines whose workflow was lost: closes them and releases the hold.
crons.interval("reap-stale-pipelines", { minutes: 1 }, internal.pipelineRuns.reapStale);

// Remove agents archived for over 24h (creators can mark them active again before that)
crons.interval("purge-archived-agents", { hours: 24 }, internal.agents.purgeArchived);

// Creator earnings clear 48 hours after the run, then move into the creator's wallet
crons.interval("release-creator-earnings", { hours: 1 }, internal.revenue.releaseDue);

// Skills leave the 48-hour review window and become fully published
crons.interval("promote-reviewed-skills", { hours: 1 }, internal.skills.promoteReviewed);

// Old run event feeds and answered MCP requests (kept 30 days). Chef's own memory is cleaned by /api/cron/chef-cleanup
crons.interval("purge-old-data", { hours: 24 }, internal.cleanup.purgeOld, {});

export default crons;
