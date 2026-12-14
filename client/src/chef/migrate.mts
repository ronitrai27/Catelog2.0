/**
 * Deploy-time migration: creates the LangGraph checkpoint tables and the search index schema.
 * Run once per deploy (`pnpm chef:migrate`), never on server boot in production.
 */
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import pg from "pg";
import { ensureSearchSchema, searchPool } from "../search/db";
import { ensureAuditSchema } from "./audit/db";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[chef:migrate] DATABASE_URL is not set");
  process.exit(1);
}

const t = Date.now();
const saver = PostgresSaver.fromConnString(url);
await saver.setup();
console.log(`[chef:migrate] ✓ checkpoint tables ready (${Date.now() - t}ms)`);
// saver.end() can hang after setup(); never let it block the search schema below
await Promise.race([saver.end(), new Promise((r) => setTimeout(r, 3000))]);

const audit = new pg.Client({ connectionString: url });
await audit.connect();
await ensureAuditSchema(audit);
await audit.end();
console.log("[chef:migrate] ✓ audit and token tables ready");

await ensureSearchSchema({ force: true }); // always the full DDL here: this is where the schema is made
console.log("[chef:migrate] ✓ search schema ready");
await searchPool().end();
process.exit(0); // the checkpoint saver's pool can keep the process alive
