import type { FeedbackBox, FeedbackPoint } from '@zomfy/protocol'
import type { FeedbackMark } from './feedback-store'

/** Where a mark's number sits. */
export function anchorOf(mark: FeedbackMark): FeedbackPoint {
  if (mark.kind === 'element') return [mark.box.x, mark.box.y]
  // At the start, so an arrow's head and a stroke's end stay visible.
  const first = mark.points[0]!
  const last = mark.points[mark.points.length - 1]!
  if (mark.kind === 'rect') return [Math.min(first[0], last[0]), Math.min(first[1], last[1])]
  return first
}

/** The area a mark covers in its view (CSS px from the viewport's top-left): an element's box, a drawing's bounds. */
export function extentOf(mark: FeedbackMark): FeedbackBox {
  if (mark.kind === 'element') return mark.box
  const xs = mark.points.map(([x]) => x)
  const ys = mark.points.map(([, y]) => y)
  const pad = 8
  return { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, width: Math.max(...xs) - Math.min(...xs) + 2 * pad, height: Math.max(...ys) - Math.min(...ys) + 2 * pad }
}
