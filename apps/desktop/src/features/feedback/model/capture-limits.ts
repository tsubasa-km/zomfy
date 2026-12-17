// What keeps a shot from ever freezing the window (docs/specs/dev-feedback-overlay.md, "How a shot is
// taken"): it has a time limit, after which its marks go without it, and work done on the page's own
// thread is cut into short slices, so clicks, keys and that limit still run in between.

/** The web view's own capture. */
export const NATIVE_LIMIT_MS = 2500;
/**
 * How long the overlay's chrome stays out of the web view's picture. The web view takes the frame within
 * some 80 ms of being asked, and then spends up to a second making a PNG of it; the comment box a click
 * opens must not wait for that. A frame taken later than this has the chrome in it, which harms nothing.
 */
export const CHROME_CLEAR_MS = 250;
/** The page drawing itself, in a plain browser. */
export const DOM_LIMIT_MS = 4000;
const SLICE_MS = 20;

/** What `work` gives, or null when it fails or is not done after `ms`. Never rejects. */
export function withinTime<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    work.then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
  });
}

/**
 * Call (and await) between small steps of a long job: every `slice` ms it lets the page's other
 * tasks run, and throws once `signal` is aborted, which ends the job.
 */
export function createPacer(signal: AbortSignal, slice = SLICE_MS): () => Promise<void> {
  let until = performance.now() + slice;
  return async () => {
    if (performance.now() < until) return;
    // A task, not a microtask: awaiting a settled promise gives nothing else a turn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    signal.throwIfAborted();
    until = performance.now() + slice;
  };
}
