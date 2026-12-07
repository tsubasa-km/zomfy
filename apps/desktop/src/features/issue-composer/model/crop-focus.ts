import type { FeedbackBox, FeedbackPoint } from '@zomfy/protocol'

/** The margin around a mark's area in its crop, CSS px, as the overlay's pin crops have it. */
export const CROP_MARGIN = 24

/**
 * Where `point` sits in the crop of `box` and its margin (both CSS px of the view), as fractions of
 * the crop; the crop is cut as cropFromShot and the overlay's pin crops cut it, kept inside the view.
 */
export function focusInCrop(box: FeedbackBox, point: FeedbackPoint, view: { width: number; height: number }, margin = CROP_MARGIN): { x: number; y: number } {
  const left = Math.max(0, box.x - margin)
  const top = Math.max(0, box.y - margin)
  const width = Math.min(view.width, box.x + box.width + margin) - left
  const height = Math.min(view.height, box.y + box.height + margin) - top
  const fraction = (value: number, size: number) => (size > 0 ? Math.min(1, Math.max(0, value / size)) : 0.5)
  return { x: fraction(point[0] - left, width), y: fraction(point[1] - top, height) }
}

