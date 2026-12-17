/**
 * Runs `take` one batch at a time: what is added while one runs goes together in the next. Marks made
 * quickly so share a shot, and the wait for the last one is two shots at most, however many there are.
 */
export function createBatches<T>(take: (batch: T[]) => Promise<void>): { add: (item: T) => void; settled: () => Promise<void> } {
  let waiting: T[] = [];
  let running: Promise<void> | null = null;
  const drain = async () => {
    while (waiting.length) {
      const batch = waiting;
      waiting = [];
      await take(batch).catch(() => {});
    }
    running = null;
  };
  return {
    add: (item) => {
      waiting.push(item);
      running ??= drain();
    },
    settled: () => running ?? Promise.resolve(),
  };
}
