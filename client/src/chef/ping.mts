// Latency check: Postgres round trips, and the Decisions guard call. Run: pnpm chef:ping
import pg from "pg";
import { askDecisions } from "./guard/decisions";
import { GUARD_QUESTIONS, guardInput } from "./guard/questions";

const time = async <T,>(label: string, f: () => Promise<T>) => {
  const t = performance.now();
  try {
    await f();
    console.log(label.padEnd(30), Math.round(performance.now() - t), "ms");
  } catch (e) {
    console.log(label.padEnd(30), "FAILED:", e instanceof Error ? e.message : e);
  }
};
if (process.env.DATABASE_URL) {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  await time("postgres connect + SELECT 1", () => pool.query("select 1"));
  for (let i = 1; i <= 3; i++) await time(`postgres SELECT 1 (warm #${i})`, () => pool.query("select 1"));
  await pool.end();
} else console.log("postgres: DATABASE_URL not set, skipped");
for (let i = 1; i <= 3; i++) await time(`decisions guard call #${i}`, () => askDecisions(guardInput("hello", "", "understand"), GUARD_QUESTIONS));
