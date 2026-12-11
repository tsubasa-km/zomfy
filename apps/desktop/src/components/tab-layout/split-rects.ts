import { rowShares, type LayoutNode, type SplitDirection } from '@/features/layout'

// Where each pane and seam of a split tree goes, as a share of the whole area plus pixels (the
// seams' own width), so every pane can be drawn as a sibling of the others in one container
// (docs/specs/fast-switching-and-chat-bottom.md, "Panes stay where they are"): splitting or closing a
// pane then never moves another pane's DOM, and nothing in it mounts again.

export const SEAM_PX = 6
export const MIN_RATIO = 0.15
export const MAX_RATIO = 0.85

/** A length: `pct` percent of the area's side plus `px` pixels. */
export interface Length {
  pct: number
  px: number
}

export interface Rect {
  left: Length
  top: Length
  width: Length
  height: Length
}

export interface PaneSlot {
  groupId: string
  rect: Rect
}

export interface SeamSlot {
  /** The split's path in the tree ('' for the root, else 'first.second'…), as setSplitRatio takes it. */
  path: string
  direction: SplitDirection
  /** The seam itself. */
  rect: Rect
  /** The whole split it divides, for turning a pointer position into a ratio. */
  area: Rect
  /** The seams of the same row inside the split's first and second part. */
  seamsBefore: number
  seamsAfter: number
}

const len = (pct: number, px = 0): Length => ({ pct, px })
const plus = (a: Length, b: Length): Length => ({ pct: a.pct + b.pct, px: a.px + b.px })
const times = (a: Length, k: number): Length => ({ pct: a.pct * k, px: a.px * k })

const FULL: Rect = { left: len(0), top: len(0), width: len(100), height: len(100) }

/** Every pane and seam of the tree, the panes in the tree's order. */
export function splitRects(root: LayoutNode): { panes: PaneSlot[]; seams: SeamSlot[] } {
  const panes: PaneSlot[] = []
  const seams: SeamSlot[] = []
  const visit = (node: LayoutNode, rect: Rect, path: string) => {
    if (node.type === 'leaf') {
      panes.push({ groupId: node.groupId, rect })
      return
    }
    const ratio = node.ratio ?? 0.5
    const child = (side: 'first' | 'second') => (path ? `${path}.${side}` : side)
    const across = node.direction === 'horizontal'
    const side = across ? rect.width : rect.height
    // The seams of the whole row take their pixels first and its panes share the rest, so equal shares are
    // equal to the pixel however the row is nested (docs/specs/splitting-panes.md).
    const seamsBefore = rowShares(node.first, node.direction).length - 1
    const seamsAfter = rowShares(node.second, node.direction).length - 1
    const rest = plus(side, len(0, -SEAM_PX * (1 + seamsBefore + seamsAfter)))
    const firstSize = plus(times(rest, ratio), len(0, SEAM_PX * seamsBefore))
    const secondSize = plus(times(rest, 1 - ratio), len(0, SEAM_PX * seamsAfter))
    const start = across ? rect.left : rect.top
    const seamStart = plus(start, firstSize)
    const secondStart = plus(seamStart, len(0, SEAM_PX))
    const part = (at: Length, size: Length): Rect =>
      across ? { ...rect, left: at, width: size } : { ...rect, top: at, height: size }
    visit(node.first, part(start, firstSize), child('first'))
    seams.push({ path, direction: node.direction, rect: part(seamStart, len(0, SEAM_PX)), area: rect, seamsBefore, seamsAfter })
    visit(node.second, part(secondStart, secondSize), child('second'))
  }
  visit(root, FULL, '')
  return { panes, seams }
}

const css = (l: Length) => (l.px === 0 ? `${round(l.pct)}%` : `calc(${round(l.pct)}% ${l.px < 0 ? '-' : '+'} ${round(Math.abs(l.px))}px)`)
const round = (n: number) => Math.round(n * 1000) / 1000

/** A rect as the absolute position of an element in the area. */
export function rectStyle(rect: Rect): { left: string; top: string; width: string; height: string } {
  return { left: css(rect.left), top: css(rect.top), width: css(rect.width), height: css(rect.height) }
}

/** A length in pixels, in an area `size` pixels across. */
export function toPx(l: Length, size: number): number {
  return (l.pct / 100) * size + l.px
}

/** The tree with the split at `path` set to `ratio`. */
export function withRatio(node: LayoutNode, path: string, ratio: number): LayoutNode {
  const at = (n: LayoutNode, steps: string[]): LayoutNode => {
    if (n.type === 'leaf') return n
    if (steps.length === 0) return { ...n, ratio }
    const [step, ...rest] = steps
    return step === 'first' ? { ...n, first: at(n.first, rest) } : { ...n, second: at(n.second, rest) }
  }
  return at(node, path ? path.split('.') : [])
}

/** The ratio a pointer at `pointer` px (along the split, from the area's edge) asks for. */
export function ratioAt(pointer: number, areaStart: number, areaSize: number, { seamsBefore, seamsAfter }: Pick<SeamSlot, 'seamsBefore' | 'seamsAfter'>): number {
  const raw = (pointer - areaStart - SEAM_PX * (seamsBefore + 0.5)) / Math.max(1, areaSize - SEAM_PX * (1 + seamsBefore + seamsAfter))
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, raw))
}
