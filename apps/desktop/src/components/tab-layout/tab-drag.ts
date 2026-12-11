import { layoutKeyOf, layoutSplits } from "@/lib/layout-key";
import { useSyncExternalStore } from 'react'
import { createPointerDragChannel, type DragPoint } from '@/lib/pointer-drag'
import { CHAT_COMPOSER_DROP_SELECTOR, chatComposerDropTarget } from '@/lib/chat-composer-drop'
import { layoutFor } from '@/features/layout'
import { directionOf, inEqualRow, type LayoutNode, type SplitMode, type SplitSide } from '@/features/layout'
import type { Tab } from './tab-model'
import { containsPoint, resolveSplitZone } from './tab-drop-geometry'

// Tab drags (Orca's useTabDragSplit, tab-insertion.ts, tab-drop-zone.ts,
// tab-group-panel-split-target.ts), on pointer events.

export interface DraggedTab {
  layoutKey: string
  tabId: string
  groupId: string
  kind: Tab['kind']
  /** Dragged out of a tool drawer: the tab is in no group of the layout (docs/specs/drawer-tabs.md). */
  fromDrawer?: boolean
}

/** Tab activation waits for the click, so ordinary jitter must not start a drag (Orca). */
export const TAB_DRAG_ACTIVATION_DISTANCE_PX = 12

// A composer inside a pane is the innermost target there, so it wins over the pane's split zones.
export const tabDrag = createPointerDragChannel<DraggedTab>([
  {
    selector: CHAT_COMPOSER_DROP_SELECTOR,
    target: chatComposerDropTarget<DraggedTab>('harness:tab-drop', ({ layoutKey, tabId, kind }) => [{ layoutKey, tabId, kind }])
  }
])

export interface InsertionMark {
  tabId: string
  side: 'before' | 'after'
}

export type TabDropTarget =
  | { kind: 'insert'; groupId: string; index: number; mark: InsertionMark | null }
  | { kind: 'split'; groupId: string; side: SplitSide; mode: SplitMode }
  | { kind: 'move'; groupId: string }
  /** Over the dragged tab itself, or a pane where the drop changes nothing. */
  | { kind: 'none' }

let insertion: InsertionMark | null = null
const insertionListeners = new Set<() => void>()

export function setInsertionMark(next: InsertionMark | null): void {
  if (insertion?.tabId === next?.tabId && insertion?.side === next?.side) return
  insertion = next
  for (const listener of insertionListeners) listener()
}

export function useInsertionMark(tabId: string): InsertionMark['side'] | null {
  return useSyncExternalStore(
    (listener) => {
      insertionListeners.add(listener)
      return () => insertionListeners.delete(listener)
    },
    () => (insertion?.tabId === tabId ? insertion.side : null)
  )
}

function directSiblingOnSide(node: Extract<LayoutNode, { type: 'split' }>, groupId: string, side: SplitSide): string | null {
  const { first, second, direction } = node
  if (first.type === 'leaf' && first.groupId === groupId && second.type === 'leaf') {
    if ((direction === 'horizontal' && side === 'right') || (direction === 'vertical' && side === 'down')) return second.groupId
  }
  if (second.type === 'leaf' && second.groupId === groupId && first.type === 'leaf') {
    if ((direction === 'horizontal' && side === 'left') || (direction === 'vertical' && side === 'up')) return first.groupId
  }
  return null
}

function siblingOnSide(node: LayoutNode, groupId: string, side: SplitSide): string | null {
  if (node.type === 'leaf') return null
  return directSiblingOnSide(node, groupId, side) ?? siblingOnSide(node.first, groupId, side) ?? siblingOnSide(node.second, groupId, side)
}

/** Orca's isPaneColumnSplitDropNoOp: the split would rebuild the layout it started from. */
export function isSplitDropNoOp(
  root: LayoutNode,
  sourceGroupId: string,
  sourceTabCount: number,
  targetGroupId: string,
  side: SplitSide,
  mode: SplitMode
): boolean {
  if (sourceGroupId === targetGroupId) return sourceTabCount <= 1
  // A row the person resized becomes equal, its panes in the order they were.
  if (mode === 'equal' && !inEqualRow(root, targetGroupId, directionOf(side))) return false
  return sourceTabCount === 1 && siblingOnSide(root, targetGroupId, side) === sourceGroupId
}

/** The tabs of a row (an element holding a `[role="tablist"]`) that are scrolled into view. */
export function visibleTabs(strip: Element): HTMLElement[] {
  const list = strip.querySelector('[role="tablist"]')?.getBoundingClientRect()
  return [...strip.querySelectorAll<HTMLElement>('[data-tab-id]')].filter((tab) => {
    const rect = tab.getBoundingClientRect()
    return !list || (rect.right > list.left && rect.left < list.right)
  })
}

/**
 * Where in a row of tabs (`tabs`, shown in `order`) a tab dropped at `point` goes: beside the tab
 * nearest the pointer. Null over the dragged tab itself, where the drop changes nothing.
 */
export function rowInsertion(
  tabs: HTMLElement[],
  order: string[],
  draggedId: string,
  point: DragPoint
): { index: number; mark: InsertionMark | null } | null {
  if (tabs.length === 0) return { index: order.length, mark: null }
  // Orca's closest-centre collision: the tab nearest the pointer along the strip.
  const distance = (tab: HTMLElement) => {
    const rect = tab.getBoundingClientRect()
    return point.x < rect.left ? rect.left - point.x : point.x > rect.right ? point.x - rect.right : 0
  }
  const hovered = tabs.reduce((best, tab) => (distance(tab) < distance(best) ? tab : best))
  const hoveredId = hovered.dataset.tabId ?? ''
  if (hoveredId === draggedId) return null
  const rect = hovered.getBoundingClientRect()
  const after = point.x >= rect.left + rect.width / 2
  const at = order.indexOf(hoveredId)
  const index = at === -1 ? order.length : at + (after ? 1 : 0)
  // Orca's resolveTabIndicatorEdges: "after this tab" is drawn as "before the next one".
  const next = after ? tabs[tabs.indexOf(hovered) + 1]?.dataset.tabId : undefined
  const mark: InsertionMark = next ? { tabId: next, side: 'before' } : { tabId: hoveredId, side: after ? 'after' : 'before' }
  return { index, mark }
}

/**
 * Where a tab dropped at `point` over `pane` (a TabGroupPane root: tabs, body and its right sidebar)
 * would go. A split divides the whole pane, so the zones are measured on it, sidebar included.
 */
export function resolveTabDropTarget(drag: DraggedTab, groupId: string, pane: HTMLElement, point: DragPoint): TabDropTarget {
  const layout = layoutFor(layoutKeyOf(drag.layoutKey))
  const order = layout.groups[groupId]?.tabOrder ?? []
  const strip = pane.querySelector('[data-tab-group-strip-id]')
  const body = pane.querySelector('[data-tab-group-body-id]')
  if (!strip || !body) return { kind: 'none' }
  const sidebar = pane.querySelector('[data-pane-sidebar]')?.getBoundingClientRect() ?? null
  const overSidebar = sidebar !== null && containsPoint(sidebar, point)

  // The strip is for reordering only; splits open from the body's edges (Orca).
  if (!overSidebar && point.y < strip.getBoundingClientRect().bottom) {
    const slot = rowInsertion(visibleTabs(strip), order, drag.tabId, point)
    return slot ? { kind: 'insert', groupId, ...slot } : { kind: 'none' }
  }

  const sourceCount = layout.groups[drag.groupId]?.tabOrder.length ?? 0
  // The floating panel does not split: its edges add to the pane as its body does.
  const zone = layoutSplits(layoutKeyOf(drag.layoutKey)) ? resolveSplitZone(pane.getBoundingClientRect(), body.getBoundingClientRect(), point, sidebar) : null
  if (zone && !isSplitDropNoOp(layout.root, drag.groupId, sourceCount, groupId, zone.side, zone.mode)) return { kind: 'split', groupId, ...zone }
  // A no-op edge falls back to the pane body, as Orca's pane-body droppable does.
  return drag.groupId === groupId ? { kind: 'none' } : { kind: 'move', groupId }
}
