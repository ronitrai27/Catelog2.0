/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agentPage from "../agentPage.js";
import type * as agents from "../agents.js";
import type * as apiKeys from "../apiKeys.js";
import type * as apiKeysActions from "../apiKeysActions.js";
import type * as auth from "../auth.js";
import type * as chat from "../chat.js";
import type * as chatRuns from "../chatRuns.js";
import type * as chefAgents from "../chefAgents.js";
import type * as chefFeedback from "../chefFeedback.js";
import type * as chefSkills from "../chefSkills.js";
import type * as cleanup from "../cleanup.js";
import type * as contact from "../contact.js";
import type * as creatorRevenue from "../creatorRevenue.js";
import type * as crons from "../crons.js";
import type * as demoModels from "../demoModels.js";
import type * as escrow from "../escrow.js";
import type * as health from "../health.js";
import type * as http from "../http.js";
import type * as ledger from "../ledger.js";
import type * as lib_pipelineIO from "../lib/pipelineIO.js";
import type * as lib_pipelineOps from "../lib/pipelineOps.js";
import type * as lib_pipelinePrice from "../lib/pipelinePrice.js";
import type * as mcpAgents from "../mcpAgents.js";
import type * as mcpApprovalEmail from "../mcpApprovalEmail.js";
import type * as mcpRuns from "../mcpRuns.js";
import type * as mcpSkills from "../mcpSkills.js";
import type * as n8nAgents from "../n8nAgents.js";
import type * as pipeline from "../pipeline.js";
import type * as pipelineRuns from "../pipelineRuns.js";
import type * as pipelines from "../pipelines.js";
import type * as razorpay from "../razorpay.js";
import type * as revenue from "../revenue.js";
import type * as reviews from "../reviews.js";
import type * as runs from "../runs.js";
import type * as skillReviews from "../skillReviews.js";
import type * as skills from "../skills.js";
import type * as temporal from "../temporal.js";
import type * as transactions from "../transactions.js";
import type * as wallet from "../wallet.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agentPage: typeof agentPage;
  agents: typeof agents;
  apiKeys: typeof apiKeys;
  apiKeysActions: typeof apiKeysActions;
  auth: typeof auth;
  chat: typeof chat;
  chatRuns: typeof chatRuns;
  chefAgents: typeof chefAgents;
  chefFeedback: typeof chefFeedback;
  chefSkills: typeof chefSkills;
  cleanup: typeof cleanup;
  contact: typeof contact;
  creatorRevenue: typeof creatorRevenue;
  crons: typeof crons;
  demoModels: typeof demoModels;
  escrow: typeof escrow;
  health: typeof health;
  http: typeof http;
  ledger: typeof ledger;
  "lib/pipelineIO": typeof lib_pipelineIO;
  "lib/pipelineOps": typeof lib_pipelineOps;
  "lib/pipelinePrice": typeof lib_pipelinePrice;
  mcpAgents: typeof mcpAgents;
  mcpApprovalEmail: typeof mcpApprovalEmail;
  mcpRuns: typeof mcpRuns;
  mcpSkills: typeof mcpSkills;
  n8nAgents: typeof n8nAgents;
  pipeline: typeof pipeline;
  pipelineRuns: typeof pipelineRuns;
  pipelines: typeof pipelines;
  razorpay: typeof razorpay;
  revenue: typeof revenue;
  reviews: typeof reviews;
  runs: typeof runs;
  skillReviews: typeof skillReviews;
  skills: typeof skills;
  temporal: typeof temporal;
  transactions: typeof transactions;
  wallet: typeof wallet;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
};
