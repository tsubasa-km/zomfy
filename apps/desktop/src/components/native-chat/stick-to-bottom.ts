/**
 * Back this close to the bottom, a transcript the person let go follows again. Small: a short move
 * up must not count as "still at the bottom", or output arriving the next frame pulls it back.
 */
export const STICK_DISTANCE_PX = 4

export interface ScrollMetrics {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

export function distanceFromBottom(m: ScrollMetrics): number {
  return Math.max(0, m.scrollHeight - m.scrollTop - m.clientHeight)
}

/**
 * Whether a transcript still follows its latest output after a scroll event. A move up lets go
 * (unless it is only the bottom coming nearer, as when content shrinks under it); it follows again
 * only once a move down reaches the bottom. Output that grows under a transcript held at the bottom
 * also fires scroll events, which leave it away from the bottom for a moment without the person
 * having scrolled: those keep what it had. `previousTop` is the scroll position the last event saw.
 */
export function stickAfterScroll(stuck: boolean, previousTop: number, m: ScrollMetrics): boolean {
  // A transcript out of sight has no height; its scroll events say nothing.
  if (m.clientHeight === 0) return stuck
  const distance = distanceFromBottom(m)
  if (m.scrollTop < previousTop - 1) return stuck && distance <= 1
  if (distance <= STICK_DISTANCE_PX) return true
  return stuck
}

/** What the person did to the transcript, seen before the scroll it causes. */
export type ScrollInput =
  | { kind: 'wheel'; deltaY: number }
  | { kind: 'key'; key: string; shiftKey: boolean }
  /** A press on the transcript's scrollbar: dragging the thumb, or paging by its track. */
  | { kind: 'scrollbar' }
  /** A finger moving on a touch screen; positive dy moves the content down (scrolls up). */
  | { kind: 'touch'; dy: number }

const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home'])

/**
 * Whether the input lets go of the bottom. Decided when the input arrives, before its scroll is
 * applied, so output streaming in meanwhile cannot pull the transcript back down: the scroll event
 * comes a frame later, after a follow has already set the position back to the bottom.
 */
export function letsGoOfBottom(input: ScrollInput): boolean {
  switch (input.kind) {
    case 'wheel':
      return input.deltaY < 0
    case 'key':
      return UP_KEYS.has(input.key) || (input.key === ' ' && input.shiftKey)
    case 'scrollbar':
      return true
    case 'touch':
      return input.dy > 0
  }
}
