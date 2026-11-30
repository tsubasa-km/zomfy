/** Within this of the bottom the transcript follows new output (Orca's autoscroll). */
export const STICK_DISTANCE_PX = 80

export interface ScrollMetrics {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

export function distanceFromBottom(m: ScrollMetrics): number {
  return Math.max(0, m.scrollHeight - m.scrollTop - m.clientHeight)
}

/**
 * Whether a transcript still follows its latest output after a scroll event. Only a move up away
 * from the bottom lets go: output that grows under a transcript held at the bottom also fires
 * scroll events (the browser's, or ours setting it back), and those leave it more than
 * `STICK_DISTANCE_PX` from the bottom for a moment without the person having scrolled.
 * `previousTop` is the scroll position the last event saw.
 */
export function stickAfterScroll(stuck: boolean, previousTop: number, m: ScrollMetrics): boolean {
  // A transcript out of sight has no height; its scroll events say nothing.
  if (m.clientHeight === 0) return stuck
  if (distanceFromBottom(m) < STICK_DISTANCE_PX) return true
  if (m.scrollTop < previousTop - 1) return false
  return stuck
}
