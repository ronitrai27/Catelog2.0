import "dotenv/config";
import { GtmInputSchema } from "./schema.js";
import { NODE_PROGRESS, runGtm } from "./graph.js";

const input = GtmInputSchema.parse({
  product: "An AI agent that triages customer support tickets for small Shopify stores and drafts replies.",
  targetMarket: "Small Shopify brands in the US",
  budgetUsd: 2000,
});

const started = Date.now();
const out = await runGtm(input, {
  stream: { delta: (c: string) => process.stdout.write(c) } as never,
  onNode: (n) => console.log(`\n[${((Date.now() - started) / 1000).toFixed(1)}s] ${NODE_PROGRESS[n]?.label ?? n}`),
});
console.log("\n");
console.log(out.report);
