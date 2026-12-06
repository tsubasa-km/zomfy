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

export function removeLeaf(node: LayoutNode, groupId: string): LayoutNode | null {
  if (node.type === 'leaf') return node.groupId === groupId ? null : node
  const first = removeLeaf(node.first, groupId)
  const second = removeLeaf(node.second, groupId)
  if (!first) return second
  if (!second) return first
  return first === node.first && second === node.second ? node : { ...node, first, second }
}

export function insertBeside(node: LayoutNode, targetGroupId: string, newGroupId: string, side: SplitSide): LayoutNode {
  if (node.type === 'leaf') {
    if (node.groupId !== targetGroupId) return node
    const created: LayoutNode = { type: 'leaf', groupId: newGroupId }
    const before = side === 'left' || side === 'up'
    return {
      type: 'split',
      direction: side === 'left' || side === 'right' ? 'horizontal' : 'vertical',
      first: before ? created : node,
      second: before ? node : created,
      ratio: 0.5
    }
  }
  return {
    ...node,
    first: insertBeside(node.first, targetGroupId, newGroupId, side),
    second: insertBeside(node.second, targetGroupId, newGroupId, side)
  }
}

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
