import type { ProjectRef } from '@/features/projects'
import { leafGroupIds, removeLeaf } from './layout-tree'
import type { TabGroup, WindowLayout } from './tab-layout-store'

// Pure operations on the tab groups of a layout (stores/tab-layout-store.ts): a new group, a tab brought to
// the front of one, tabs taken out, empty groups closed. The store keeps the layouts and saves them.

const MAX_RECENT = 30

export function newGroup(tabOrder: string[] = []): TabGroup {
  return { id: `group:${crypto.randomUUID()}`, tabOrder, activeTabId: tabOrder.at(-1) ?? null, recentTabIds: [] }
}

export function touch(group: TabGroup, tabId: string): TabGroup {
  return {
    ...group,
    activeTabId: tabId,
    recentTabIds: [...group.recentTabIds.filter((id) => id !== tabId), tabId].slice(-MAX_RECENT)
  }
}

/** Drops tabs from a group; an active tab that goes falls back to the previously active one. */
export function withoutTabs(group: TabGroup, ids: ReadonlySet<string>): TabGroup {
  if (!group.tabOrder.some((id) => ids.has(id)) && !group.recentTabIds.some((id) => ids.has(id))) return group
  const tabOrder = group.tabOrder.filter((id) => !ids.has(id))
  const recentTabIds = group.recentTabIds.filter((id) => !ids.has(id) && tabOrder.includes(id))
  let activeTabId = group.activeTabId
  if (activeTabId === null || ids.has(activeTabId)) {
    const index = activeTabId ? group.tabOrder.indexOf(activeTabId) : -1
    // The pane's most recently shown tab comes to the front (docs/specs/project-panes.md).
    activeTabId = recentTabIds.at(-1) ?? tabOrder[Math.min(Math.max(index, 0), tabOrder.length - 1)] ?? null
  }
  return { ...group, tabOrder, recentTabIds, activeTabId }
}

/** Removes a group from the tree, focusing its neighbour; the last group always stays. */
export function dropGroup(layout: WindowLayout, groupId: string): WindowLayout {
  const order = leafGroupIds(layout.root)
  if (order.length <= 1 || !layout.groups[groupId]) return layout
  const root = removeLeaf(layout.root, groupId) ?? layout.root
  const { [groupId]: _gone, ...groups } = layout.groups
  const index = order.indexOf(groupId)
  const neighbour = order[index - 1] ?? order[index + 1] ?? leafGroupIds(root)[0]!
  return { root, groups, focusedGroupId: layout.focusedGroupId === groupId ? neighbour : layout.focusedGroupId }
}

/**
 * Closes the panes a change emptied: empty in `layout` and holding tabs in `before`, the layout before the
 * change. A pane made empty on purpose (`Split right` with nothing remembered) stays until it is closed.
 */
export function collapseEmptyGroups(layout: WindowLayout, before: WindowLayout): WindowLayout {
  let next = layout
  for (const id of leafGroupIds(layout.root)) {
    if (next.groups[id]?.tabOrder.length === 0 && (before.groups[id]?.tabOrder.length ?? 0) > 0) next = dropGroup(next, id)
  }
  return next
}

/** A pane window's first layout: one pane of `project` holding `tabIds`, `activeTabId` in front. */
export function newWindowLayout(project: ProjectRef | null, tabIds: readonly string[], activeTabId: string | null): WindowLayout {
  const group = { ...newGroup([...tabIds]), project }
  const front = activeTabId !== null && tabIds.includes(activeTabId) ? activeTabId : (tabIds.at(-1) ?? null)
  const placed = front === null ? group : touch(group, front)
  return { root: { type: 'leaf', groupId: placed.id }, groups: { [placed.id]: placed }, focusedGroupId: placed.id }
}

/** Takes tabs out of every pane of a layout, closing the panes that leaves empty. */
export const withoutTabsIn = (layout: WindowLayout, ids: ReadonlySet<string>): WindowLayout =>
  collapseEmptyGroups({ ...layout, groups: Object.fromEntries(Object.entries(layout.groups).map(([id, g]) => [id, withoutTabs(g, ids)])) }, layout)

/**
 * The layout as one pane: every pane's tabs, in reading order, in the focused one, which keeps its project and
 * front tab (the floating panel's layout saved while it could split; plan leaf W6).
 */
export function onePane(layout: WindowLayout): WindowLayout {
  const order = leafGroupIds(layout.root)
  if (order.length <= 1) return layout
  const kept = layout.groups[layout.focusedGroupId] ?? layout.groups[order[0]!]!
  const groups = order.flatMap((id) => layout.groups[id] ?? [])
  const tabOrder = groups.flatMap((g) => g.tabOrder)
  const recentTabIds = [...groups.filter((g) => g.id !== kept.id).flatMap((g) => g.recentTabIds), ...kept.recentTabIds]
  const group: TabGroup = { ...kept, tabOrder, recentTabIds }
  return { root: { type: 'leaf', groupId: group.id }, groups: { [group.id]: group }, focusedGroupId: group.id }
}
