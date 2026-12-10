/**
 * Per-turn stage timings, printed as one line per phase (see `print`). One Timing lives in the request store for the
 * turn; every stage adds a part with an emoji key:
 *   🔐 auth  🚦 rate limit  ⏳ compaction wait  🧵 thread load  🛡️ guard (🧭 Decisions, 🕵️ Prompt Guard)
 *   🚀 agent start  📋 context build  ⚡ model time to first chunk  🧠 reasoning  🔧 tools  💬 answer stream
 *   💾 save  🗂️ trace  🧹 compaction  📡 trace flush
 */
const fmt = (ms: number) => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`);

export class Timing {
  private parts: string[] = [];
  private marks = new Map<string, number>();
  private readonly t0 = performance.now();
  private tools = 0;

  constructor(readonly chatId: string) {}

  /** Milliseconds since the request started. */
  now(): number {
    return performance.now() - this.t0;
  }

  mark(name: string): void {
    this.marks.set(name, this.now());
  }

  /** Milliseconds since `mark(name)`, or null if it was never set. */
  since(name: string): number | null {
    const m = this.marks.get(name);
    return m === undefined ? null : this.now() - m;
  }

  /** Adds `🔐 auth 5ms`. Parts under `minMs` are left out to keep the line short. */
  add(icon: string, label: string, ms: number | null | undefined, minMs = 0): void {
    if (ms === null || ms === undefined || ms < minMs) return;
    this.parts.push(`${icon} ${label} ${fmt(ms)}`);
  }

  /** Free text part, e.g. `🧹 compact skip`. */
  note(icon: string, label: string, text: string): void {
    this.parts.push(`${icon} ${label} ${text}`);
  }

  addTool(ms: number): void {
    this.tools += ms;
  }

  async span<T>(icon: string, label: string, fn: () => Promise<T>, minMs = 0): Promise<T> {
    const t = performance.now();
    try {
      return await fn();
    } finally {
      this.add(icon, label, performance.now() - t, minMs);
    }
  }

  /** Prints the collected parts as one line and clears them. */
  print(head: string): void {
    if (this.tools > 0) this.add("🔧", "tools", this.tools);
    if (!this.parts.length) return;
    console.log(`${head} ${this.chatId.slice(0, 8)} │ ${this.parts.join("  ")}`);
    this.parts = [];
    this.tools = 0;
  }
}
