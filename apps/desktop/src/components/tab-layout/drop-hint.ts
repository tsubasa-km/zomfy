import { useSyncExternalStore } from 'react'
import { directionOf, insertBeside, removeLeaf, rowAsPanes, type LayoutNode } from '@/features/layout'
import { rectStyle, splitRects } from './split-rects'
import type { TabDropTarget } from './tab-drag'

// What a drag over a pane would make (docs/specs/splitting-panes.md): the pane under the pointer says it, the
// panes' area (SplitLayout) draws it, as an equal split changes the whole row.

export interface DropHint {
  layoutKey: string
  /** The pane it joins or replaces, or the split it makes. */
  target: Extract<TabDropTarget, { kind: 'split' | 'move' }>
  /** The pane the drag leaves empty, which closes. */
  closing: string | null
}

let hint: DropHint | null = null
const listeners = new Set<() => void>()

export function setDropHint(next: DropHint | null): void {
  if (JSON.stringify(hint) === JSON.stringify(next)) return
  hint = next
  for (const listener of listeners) listener()
}

/** The hint to draw among the panes of `layoutKey`. */
export function useDropHint(layoutKey: string): DropHint | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => (hint?.layoutKey === layoutKey ? hint : null)
  )
}

const NEW_PANE = 'new-pane'

/** The places the hint marks, in `root`'s area: the new pane's (`taken`), and for an equal split its row's others. */
export function hintRects(root: LayoutNode, { target, closing }: Pick<DropHint, 'target' | 'closing'>): { id: string; taken: boolean; style: ReturnType<typeof rectStyle> }[] {
  const at = (tree: LayoutNode, ids: readonly string[], taken: string) =>
    splitRects(tree).panes.flatMap((pane) => (ids.includes(pane.groupId) ? [{ id: pane.groupId, taken: pane.groupId === taken, style: rectStyle(pane.rect) }] : []))
  if (target.kind === 'move') return at(root, [target.groupId], target.groupId)
  const split = insertBeside(root, target.groupId, NEW_PANE, target.side, target.mode)
  const result = (closing ? removeLeaf(split, closing) : split) ?? split
  if (target.mode !== 'equal') return at(result, [NEW_PANE], NEW_PANE)
  const row = rowAsPanes(result, NEW_PANE, directionOf(target.side))
  return at(row.root, row.shares, NEW_PANE)
}
