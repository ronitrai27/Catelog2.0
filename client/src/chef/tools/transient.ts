/**
 * A tool result that failed for a temporary reason (network, database, timeout): worth another try after a short
 * wait. Tools mark it structurally instead of the runtime guessing from the words of the message for the model.
 */
const marked = new WeakSet<object>();

/** Marks `r` as a temporary failure and returns it. */
export function asTransient<T extends object>(r: T): T {
  marked.add(r);
  return r;
}

export const isTransientResult = (r: object | null | undefined): boolean => !!r && marked.has(r);
