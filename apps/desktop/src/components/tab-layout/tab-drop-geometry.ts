import type { SplitSide } from '@/features/layout'

// The pure geometry of a drop over a pane (docs/specs/splitting-panes.md), kept free of the DOM and the stores
// so it can be tested on its own. A split divides the whole pane, its right sidebar included, so the zones are
// measured on that same rectangle (docs/specs/pane-sidebars.md).

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

/** The side a drop splits on, and whether it is the pane's outer edge, which makes the whole row equal. */
export interface SplitZone {
  side: SplitSide
  mode: 'half' | 'equal'
}

export function containsPoint(rect: Rect, point: Point): boolean {
  return point.x >= rect.left && point.x < rect.left + rect.width && point.y >= rect.top && point.y < rect.top + rect.height
}

const EDGE = { share: 0.1, min: 24, max: 56 }
const RING = { share: 0.25, min: 28 }
const MIDDLE_MIN = 48
/** Too small for three zones a hand can hit: the edge and the middle stay. */
const NARROW_EDGE_SHARE = 0.3

/** How far in from an edge, along a side `size` px long, the outer edge and the ring reach. */
export function zoneDepths(size: number): { edge: number; ring: number } {
  if (size < 2 * (EDGE.min + RING.min) + MIDDLE_MIN) return { edge: size * NARROW_EDGE_SHARE, ring: size * NARROW_EDGE_SHARE }
  const edge = Math.min(EDGE.max, Math.max(EDGE.min, size * EDGE.share))
  return { edge, ring: Math.max(edge + RING.min, size * RING.share) }
}

/**
 * The split a drop at `point` makes; null over the middle. `pane` is the whole pane, its right sidebar
 * included; `body` the tab body under its strip. The sidebar is the pane's right side, whatever the height.
 */
export function resolveSplitZone(pane: Rect, body: Rect, point: Point, sidebar: Rect | null = null): SplitZone | null {
  const x = zoneDepths(pane.width)
  const fromRight = pane.left + pane.width - point.x
  if (sidebar && containsPoint(sidebar, point)) return { side: 'right', mode: fromRight < x.edge ? 'equal' : 'half' }
  const fromLeft = point.x - pane.left
  const across = { side: fromLeft <= fromRight ? ('left' as const) : ('right' as const), depth: Math.min(fromLeft, fromRight), ...x }
  const fromTop = point.y - body.top
  const fromBottom = body.top + body.height - point.y
  const down = { side: fromTop <= fromBottom ? ('up' as const) : ('down' as const), depth: Math.min(fromTop, fromBottom), ...zoneDepths(body.height) }
  const sides = body.height > 0 ? [across, down] : [across]
  for (const mode of ['equal', 'half'] as const) {
    // In proportion to the zone's own reach, so a wide pane's corners belong to both sides alike.
    const reach = (s: (typeof sides)[number]) => s.depth / (mode === 'equal' ? s.edge : s.ring)
    const nearest = sides.reduce((best, s) => (reach(s) < reach(best) ? s : best))
    if (reach(nearest) < 1) return { side: nearest.side, mode }
  }
  return null
}
