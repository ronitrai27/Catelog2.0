import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request storage that is the same object in every bundle of this server.
 *
 * A production build puts the startup code (instrumentation, which compiles the graph) and the chat route in separate
 * bundles, each with its own copy of every module. With a plain module-level AsyncLocalStorage the route filled one
 * copy and the graph's nodes and tools read the other, empty one: every search failed in production while `next dev`,
 * which compiles the graph again inside the route, worked. Keeping it on globalThis leaves only one.
 */
const g = globalThis as unknown as { __chefStorage?: Record<string, AsyncLocalStorage<unknown>> };

export function sharedStorage<T>(name: string): AsyncLocalStorage<T> {
  const all = (g.__chefStorage ??= {});
  return (all[name] ??= new AsyncLocalStorage<unknown>()) as AsyncLocalStorage<T>;
}
