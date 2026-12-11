import { getStroke } from 'perfect-freehand'
import type { FeedbackBox, FeedbackPoint as Point } from '@zomfy/protocol'
import type { DrawingMark } from '../model/feedback-store'

/** The one colour that means "feedback": the frame, the marks and the active tool. */
export const INK = '#ec4899'
/** Marked on everything that stays out of the screenshot. */
export const CHROME = { 'data-feedback-chrome': '' } as const

/** A spot for a box of `size` beside `area` that stays on screen; next to the mark's number when none fits. */
export function placeBeside(area: FeedbackBox, size: { width: number; height: number }, element: boolean, [x, y]: Point): { left: number; top: number } {
  const gap = 10
  const margin = 8
  const right = { left: area.x + area.width + gap, top: area.y }
  const left = { left: area.x - gap - size.width, top: area.y }
  const below = { left: area.x, top: area.y + area.height + gap }
  const above = { left: area.x, top: area.y - gap - size.height }
  const fits = (spot: { left: number; top: number }) =>
    spot.left >= margin && spot.top >= margin && spot.left + size.width <= innerWidth - margin && spot.top + size.height <= innerHeight - margin
  const clamp = (spot: { left: number; top: number }) => ({
    left: Math.min(Math.max(margin, spot.left), innerWidth - size.width - margin),
    top: Math.min(Math.max(margin, spot.top), innerHeight - size.height - margin),
  })
  const spots = element ? [below, above, right, left] : [right, left, below, above]
  const spot = spots.find(fits)
  return spot ? spot : clamp({ left: x + 16, top: y - 4 })
}

function strokePath(points: Point[]): string {
  const outline = getStroke(points, { size: 5, thinning: 0.5, smoothing: 0.5, streamline: 0.5 })
  if (outline.length < 2) return ''
  const [head, ...rest] = outline
  const d = [`M ${head![0]} ${head![1]} Q`]
  for (let i = 0; i < rest.length; i++) {
    const [x0, y0] = rest[i]!
    const [x1, y1] = rest[(i + 1) % rest.length]!
    d.push(`${x0} ${y0} ${(x0 + x1) / 2} ${(y0 + y1) / 2}`)
  }
  return `${d.join(' ')} Z`
}

export function Shape({ kind, points }: { kind: DrawingMark['kind']; points: Point[] }) {
  if (points.length < 2) return null
  const [x1, y1] = points[0]!
  const [x2, y2] = points[points.length - 1]!
  if (kind === 'stroke') return <path d={strokePath(points)} fill={INK} />
  if (kind === 'rect') {
    return <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} rx={4} fill={`${INK}14`} stroke={INK} strokeWidth={3} />
  }
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const head = 14
  const wing = (side: number): string => `${x2 - head * Math.cos(angle + side * 0.45)},${y2 - head * Math.sin(angle + side * 0.45)}`
  return (
    <g stroke={INK} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
      <line x1={x1} y1={y1} x2={x2 - (head / 2) * Math.cos(angle)} y2={y2 - (head / 2) * Math.sin(angle)} />
      <polygon points={`${x2},${y2} ${wing(1)} ${wing(-1)}`} fill={INK} />
    </g>
  )
}
