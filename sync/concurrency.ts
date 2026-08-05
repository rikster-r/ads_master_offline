// Bounded-concurrency helpers for network-bound sync work. expo-sqlite's
// withTransactionAsync is documented as unsafe to call concurrently on the
// same connection (interleaved BEGIN/COMMIT), so DB writes issued from
// parallel fetches must still be serialized via createMutex — only the
// network round-trips benefit from running in parallel.

// On error, stops handing out new items but lets every already-in-flight
// call to fn finish (so their side effects/results are never lost), then
// throws the first error once everything settles. A plain Promise.all over
// eagerly-started workers would instead abandon in-flight siblings the
// moment one rejects — callers that accumulate side effects per item (e.g.
// sync/pullSync.ts's stale-file-path flush) depend on this not happening.
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  let hasError = false;
  let firstError: unknown;

  async function worker(): Promise<void> {
    while (!hasError && nextIndex < items.length) {
      const current = nextIndex++;
      try {
        results[current] = await fn(items[current], current);
      } catch (error) {
        if (!hasError) {
          hasError = true;
          firstError = error;
        }
        return;
      }
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, worker));

  if (hasError) throw firstError;

  return results;
}

// Serializes async callbacks passed to the returned function, running them
// one at a time in call order regardless of how many are in flight. A
// rejection is delivered to its own caller without blocking callbacks queued
// after it.
export function createMutex(): <T>(fn: () => Promise<T>) => Promise<T> {
  let tail: Promise<void> = Promise.resolve();

  return function withLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = tail.then(fn, fn);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}
