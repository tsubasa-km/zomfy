// The split tree of a tab layout (stores/tab-layout-store.ts), as Orca draws it: leaves are tab groups,
// splits divide their space between two children. Pure operations on the tree; the store keeps the tree
// with its groups.

export type SplitDirection = 'horizontal' | 'vertical'
export type SplitSide = 'left' | 'right' | 'up' | 'down'

export type LayoutNode =
  | { type: 'leaf'; groupId: string }
  | {
      type: 'split'
      /** horizontal = side by side, as in Orca. */
      direction: SplitDirection
      first: LayoutNode
      second: LayoutNode
      /** Flex ratio of the first child (0–1). */
      ratio?: number
    }

export function leafGroupIds(node: LayoutNode): string[] {
  return node.type === 'leaf' ? [node.groupId] : [...leafGroupIds(node.first), ...leafGroupIds(node.second)]
}

// ── Rows (docs/specs/splitting-panes.md) ────────────────────────────────
// A row is a run of nodes along one direction, however the binary tree nests it: the splits of that direction
// touching each other. What is not such a split (a pane, a split the other way) is one share of it.

type Split = Extract<LayoutNode, { type: 'split' }>
type Path = readonly ('first' | 'second')[]

/** How a new pane shares the space: the split pane's half; its row made equal; or equal only where it is now. */
export type SplitMode = 'half' | 'equal' | 'auto'

/** Shares closer than this are equal: a divider is dragged to a pixel, not to a fraction. */
const SAME_SHARE = 0.005

export const directionOf = (side: SplitSide): SplitDirection => (side === 'left' || side === 'right' ? 'horizontal' : 'vertical')

function isSplit(node: LayoutNode, direction: SplitDirection): node is Split {
  return node.type === 'split' && node.direction === direction
}

function pathTo(node: LayoutNode, groupId: string): Path | null {
  if (node.type === 'leaf') return node.groupId === groupId ? [] : null
  const first = pathTo(node.first, groupId)
  if (first) return ['first', ...first]
  const second = pathTo(node.second, groupId)
  return second && ['second', ...second]
}

function nodeAt(node: LayoutNode, path: Path): LayoutNode {
  return path.reduce((at, step) => (at.type === 'split' ? at[step] : at), node)
}

function changeAt(node: LayoutNode, path: Path, change: (node: LayoutNode) => LayoutNode): LayoutNode {
  const [step, ...rest] = path
  if (step === undefined) return change(node)
  return node.type === 'leaf' ? node : { ...node, [step]: changeAt(node[step], rest, change) }
}

/** The top of the row the split at `path` is part of. */
function rowTop(root: LayoutNode, path: Path): Path {
  const split = nodeAt(root, path)
  let top = path
  while (split.type === 'split' && top.length > 0 && isSplit(nodeAt(root, top.slice(0, -1)), split.direction)) top = top.slice(0, -1)
  return top
}

/** Each share of the row `node` is the top of, as a part of 1. */
export function rowShares(node: LayoutNode, direction: SplitDirection): number[] {
  if (!isSplit(node, direction)) return [1]
  const ratio = node.ratio ?? 0.5
  return [...rowShares(node.first, direction).map((s) => s * ratio), ...rowShares(node.second, direction).map((s) => s * (1 - ratio))]
}

function isEqual(node: LayoutNode): boolean {
  if (node.type === 'leaf') return true
  const shares = rowShares(node, node.direction)
  return Math.max(...shares) - Math.min(...shares) < SAME_SHARE
}

/** The row `node` is the top of, every share the same; what the shares hold stays as it is. */
function evened(node: LayoutNode, direction: SplitDirection): LayoutNode {
  if (!isSplit(node, direction)) return node
  const first = rowShares(node.first, direction).length
  const second = rowShares(node.second, direction).length
  return { ...node, first: evened(node.first, direction), second: evened(node.second, direction), ratio: first / (first + second) }
}

const evenAt = (root: LayoutNode, path: Path): LayoutNode => changeAt(root, path, (node) => (node.type === 'leaf' ? node : evened(node, node.direction)))

/** The row of the split at `path` (as setRatioAt takes it) made equal. */
export function equalRowAt(root: LayoutNode, path: string[]): LayoutNode {
  return evenAt(root, rowTop(root, path as unknown as Path))
}

/** Whether the panes of the row (column) that `groupId` stands in along `direction` are equal. */
export function inEqualRow(root: LayoutNode, groupId: string, direction: SplitDirection): boolean {
  const parent = pathTo(root, groupId)?.slice(0, -1)
  return parent !== undefined && isSplit(nodeAt(root, parent), direction) && isEqual(nodeAt(root, rowTop(root, parent)))
}

/** Takes the pane out; the rest of an equal row stays equal, else its neighbour takes its space. */
export function removeLeaf(root: LayoutNode, groupId: string): LayoutNode | null {
  const path = pathTo(root, groupId)
  if (!path) return root
  if (path.length === 0) return null
  const parent = path.slice(0, -1)
  const top = rowTop(root, parent)
  const row = nodeAt(root, top)
  const next = changeAt(root, parent, (node) => (node.type === 'leaf' ? node : path.at(-1) === 'first' ? node.second : node.first))
  return row.type === 'split' && isEqual(row) && isSplit(nodeAt(next, top), row.direction) ? evenAt(next, top) : next
}

/** A new pane on `side` of `targetGroupId`, sharing the space as `mode` says. */
export function insertBeside(root: LayoutNode, targetGroupId: string, newGroupId: string, side: SplitSide, mode: SplitMode): LayoutNode {
  const target = pathTo(root, targetGroupId)
  if (!target) return root
  const direction = directionOf(side)
  const created: LayoutNode = { type: 'leaf', groupId: newGroupId }
  const before = side === 'left' || side === 'up'
  const pair = (node: LayoutNode): LayoutNode => ({ type: 'split', direction, first: before ? created : node, second: before ? node : created, ratio: 0.5 })
  // The nearest row above the pane: a pane in a column of a row is in that row by its column.
  const nearest = target.findLastIndex((_, depth) => isSplit(nodeAt(root, target.slice(0, depth)), direction))
  if (nearest === -1 || mode === 'half') return changeAt(root, target, pair)
  const split = target.slice(0, nearest)
  const top = rowTop(root, split)
  if (mode === 'equal') return evenAt(changeAt(root, target.slice(0, nearest + 1), pair), top)
  // Only the row the pane stands in itself is kept equal.
  const next = changeAt(root, target, pair)
  return inEqualRow(root, targetGroupId, direction) ? evenAt(next, top) : next
}

/** The tree with each share of the row (column) that `groupId` stands in along `direction` drawn as one pane; `shares`: their ids. */
export function rowAsPanes(root: LayoutNode, groupId: string, direction: SplitDirection): { root: LayoutNode; shares: string[] } {
  const path = pathTo(root, groupId)
  if (!path || path.length === 0 || !isSplit(nodeAt(root, path.slice(0, -1)), direction)) return { root, shares: [groupId] }
  const shares: string[] = []
  const flat = (node: LayoutNode): LayoutNode => {
    if (isSplit(node, direction)) return { ...node, first: flat(node.first), second: flat(node.second) }
    const id = leafGroupIds(node)[0]!
    shares.push(id)
    return { type: 'leaf', groupId: id }
  }
  const top = rowTop(root, path.slice(0, -1))
  return { root: changeAt(root, top, flat), shares }
}

/** A new pane at the right end of everything. */
export function appendRight(root: LayoutNode, newGroupId: string): LayoutNode {
  const next: LayoutNode = { type: 'split', direction: 'horizontal', first: root, second: { type: 'leaf', groupId: newGroupId }, ratio: 0.5 }
  return isSplit(root, 'horizontal') && isEqual(root) ? evened(next, 'horizontal') : next
}

// ────────────────────────────────────────────────────────────────────────

export function setRatioAt(node: LayoutNode, path: string[], ratio: number): LayoutNode {
  if (node.type === 'leaf') return node
  if (path.length === 0) return { ...node, ratio }
  const [head, ...rest] = path
  return head === 'first'
    ? { ...node, first: setRatioAt(node.first, rest, ratio) }
    : { ...node, second: setRatioAt(node.second, rest, ratio) }
}

/** The group drawn at the tree's top-right corner, which carries the strip's trailing controls. */
export function topRightGroupId(node: LayoutNode): string {
  if (node.type === 'leaf') return node.groupId
  return topRightGroupId(node.direction === 'horizontal' ? node.second : node.first)
}
