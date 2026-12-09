/**
 * Deploy-time migration: creates the LangGraph checkpoint tables and the search index schema.
 * Run once per deploy (`pnpm chef:migrate`), never on server boot in production.
 */
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { ensureSearchSchema, searchPool } from "../search/db";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[chef:migrate] DATABASE_URL is not set");
  process.exit(1);
}

const t = Date.now();
const saver = PostgresSaver.fromConnString(url);
await saver.setup();
console.log(`[chef:migrate] ✓ checkpoint tables ready (${Date.now() - t}ms)`);
await saver.end();

await ensureSearchSchema({ force: true }); // always the full DDL here: this is where the schema is made
console.log("[chef:migrate] ✓ search schema ready");
await searchPool().end();
