import { useSyncExternalStore } from 'react'
import { nextFrontTab } from '@/lib/pane-context'
import type { ProjectRef } from '@/features/projects'
import { readStored, writeStored } from '@/shared/persistence'

// Orca's tab-group model (shared/tab-types.ts, store/slices/tabs): a split tree whose leaves are tab
// groups, each group its own tab order, active tab and MRU stack. The main window keeps one such
// layout for the tabs of every workspace (as an editor keeps one set of tabs); the floating panel
// and a workspace popped out into its own window each keep their own.

/** The key of the main window's layout, where a workspace's own id would otherwise stand. */
export const WINDOW_TABS = 'window'

let scopeOf: (workspaceId: string) => string = (id) => id

/** session-store says which workspaces share the window's layout; it cannot be imported from here. */
/**
 * The workspace whose set a tab belongs to in a pane (docs/specs/panes-as-workspaces.md), null for
 * a tab of no workspace; session-store knows the tabs and sets it.
 */
let tabSetOf: (tabId: string) => string | null = () => null

export function setTabSetResolver(resolve: (tabId: string) => string | null): void {
  tabSetOf = resolve
}

export function setTabScopeResolver(resolve: (workspaceId: string) => string): void {
  scopeOf = resolve
}

/** The layout a workspace's tabs live in: the window's, or its own. */
export function tabScope(workspaceId: string): string {
  return workspaceId === WINDOW_TABS ? WINDOW_TABS : scopeOf(workspaceId)
}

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

export interface TabGroup {
  id: string
  tabOrder: string[]
  activeTabId: string | null
  /** Oldest → most recent; closing the active tab returns to the previous one. */
  recentTabIds: string[]
  /**
   * The project the pane opens (docs/specs/project-panes.md), null for No project; missing until it is
   * given one (a v1 layout, a pane made by a split), when it takes its front tab's (WorkspaceTabs).
   */
  project?: ProjectRef | null
}

export interface WorkspaceLayout {
  root: LayoutNode
  groups: Record<string, TabGroup>
  focusedGroupId: string
}

export interface TabMeta {
  customTitle?: string
  pinned?: boolean
  color?: string | null
  /** Shell a terminal tab was started with, so reopening starts the same one. */
  shellId?: string
  /** A terminal or browser kept in the pull-down drawer rather than the tab strip. */
  drawer?: boolean
  /** Its place among the drawer's tabs, lowest first; tabs without one follow in the order they were made. */
  drawerRank?: number
}

export type ReopenSpec =
  | { kind: 'terminal'; shellId?: string; customTitle?: string }
  | { kind: 'editor'; editor: { kind: 'file' | 'diff'; path: string; staged: boolean } }
  | { kind: 'browser'; url: string }
  | { kind: 'chat'; sessionId: string }
  | { kind: 'panel'; panel: string }

export interface ClosedTab {
  groupId: string
  index: number
  spec: ReopenSpec
  /** The workspace the tab belonged to, where a reopened terminal, file or page starts again. */
  workspaceId?: string
}

interface TabLayoutState {
  layouts: Record<string, WorkspaceLayout>
  meta: Record<string, TabMeta>
  /** Chats that have a tab. Every other chat is kept (sidebar, Ctrl+Shift+T) but shows none. */
  open: Record<string, true>
  /** Most recent first; in memory only, as in Orca. */
  closed: Record<string, ClosedTab[]>
  /**
   * By layout, the chat tab the next chat picked in the sidebar takes the place of, as an editor's
   * preview tab: looking through chats does not pile tabs up. In memory only.
   */
  preview: Record<string, string>
}

/** v2 adds each pane's project; v1 is read once when there is no v2 yet, and left as it was. */
const STORAGE_KEY = 'zomfy.tab-layout.v2'
const V1_KEY = 'zomfy.tab-layout.v1'
const MAX_CLOSED = 20
const MAX_RECENT = 30

type Saved = Partial<Pick<TabLayoutState, 'layouts' | 'meta' | 'open'>> & { hidden?: Record<string, true> }

const readRaw = (): Saved => readStored<Saved | null>(STORAGE_KEY, null) ?? readStored<Saved | null>(V1_KEY, null) ?? {}

function readSaved(): Pick<TabLayoutState, 'layouts' | 'meta' | 'open'> {
  const raw = readRaw()
  return { layouts: raw.layouts ?? {}, meta: raw.meta ?? {}, open: raw.open ?? {} }
}

/** What storage held before chats were opened one by one: every chat had a tab unless it was listed here. */
function readLegacyHidden(): Record<string, true> | null {
  const raw = readRaw()
  return raw.open === undefined ? (raw.hidden ?? {}) : null
}

const legacyHidden = readLegacyHidden()
let state: TabLayoutState = { ...readSaved(), closed: {}, preview: {} }
const listeners = new Set<() => void>()

/**
 * A popped-out workspace window edits layouts too; each window takes the other's saves as they land.
 * Started with the window (main.tsx), not by importing this module.
 */
export function watchTabLayoutSaves(): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return
    state = { ...readSaved(), closed: state.closed, preview: state.preview }
    for (const listener of listeners) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

function commit(next: TabLayoutState): void {
  state = next
  for (const listener of listeners) listener()
  writeStored(STORAGE_KEY, { layouts: next.layouts, meta: next.meta, open: next.open })
}

export function useTabLayout<T>(select: (s: TabLayoutState) => T): T {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => select(state)
  )
}

export function getTabLayoutState(): TabLayoutState {
  return state
}

// ── Pure layout operations ──────────────────────────────────────────────

function newGroup(tabOrder: string[] = []): TabGroup {
  return { id: `group:${crypto.randomUUID()}`, tabOrder, activeTabId: tabOrder.at(-1) ?? null, recentTabIds: [] }
}

export function emptyLayout(): WorkspaceLayout {
  const group = newGroup()
  return { root: { type: 'leaf', groupId: group.id }, groups: { [group.id]: group }, focusedGroupId: group.id }
}

export function leafGroupIds(node: LayoutNode): string[] {
  return node.type === 'leaf' ? [node.groupId] : [...leafGroupIds(node.first), ...leafGroupIds(node.second)]
}

function removeLeaf(node: LayoutNode, groupId: string): LayoutNode | null {
  if (node.type === 'leaf') return node.groupId === groupId ? null : node
  const first = removeLeaf(node.first, groupId)
  const second = removeLeaf(node.second, groupId)
  if (!first) return second
  if (!second) return first
  return first === node.first && second === node.second ? node : { ...node, first, second }
}

function insertBeside(node: LayoutNode, targetGroupId: string, newGroupId: string, side: SplitSide): LayoutNode {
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

function setRatioAt(node: LayoutNode, path: string[], ratio: number): LayoutNode {
  if (node.type === 'leaf') return node
  if (path.length === 0) return { ...node, ratio }
  const [head, ...rest] = path
  return head === 'first'
    ? { ...node, first: setRatioAt(node.first, rest, ratio) }
    : { ...node, second: setRatioAt(node.second, rest, ratio) }
}

function touch(group: TabGroup, tabId: string): TabGroup {
  return {
    ...group,
    activeTabId: tabId,
    recentTabIds: [...group.recentTabIds.filter((id) => id !== tabId), tabId].slice(-MAX_RECENT)
  }
}

/** Drops tabs from a group; an active tab that goes falls back to the previously active one. */
function withoutTabs(group: TabGroup, ids: Set<string>): TabGroup {
  if (!group.tabOrder.some((id) => ids.has(id)) && !group.recentTabIds.some((id) => ids.has(id))) return group
  const tabOrder = group.tabOrder.filter((id) => !ids.has(id))
  const recentTabIds = group.recentTabIds.filter((id) => !ids.has(id) && tabOrder.includes(id))
  let activeTabId = group.activeTabId
  if (activeTabId === null || ids.has(activeTabId)) {
    const index = activeTabId ? group.tabOrder.indexOf(activeTabId) : -1
    // The pane stays on the closed tab's set while it has a tab left there.
    const closedSet = activeTabId ? tabSetOf(activeTabId) : null
    activeTabId = nextFrontTab(closedSet, recentTabIds, tabSetOf) ?? tabOrder[Math.min(Math.max(index, 0), tabOrder.length - 1)] ?? null
  }
  return { ...group, tabOrder, recentTabIds, activeTabId }
}

/** Removes a group from the tree, focusing its neighbour; the last group always stays. */
function dropGroup(layout: WorkspaceLayout, groupId: string): WorkspaceLayout {
  const order = leafGroupIds(layout.root)
  if (order.length <= 1 || !layout.groups[groupId]) return layout
  const root = removeLeaf(layout.root, groupId) ?? layout.root
  const { [groupId]: _gone, ...groups } = layout.groups
  const index = order.indexOf(groupId)
  const neighbour = order[index - 1] ?? order[index + 1] ?? leafGroupIds(root)[0]!
  return { root, groups, focusedGroupId: layout.focusedGroupId === groupId ? neighbour : layout.focusedGroupId }
}

function collapseEmptyGroups(layout: WorkspaceLayout): WorkspaceLayout {
  let next = layout
  for (const id of leafGroupIds(layout.root)) {
    if (next.groups[id]?.tabOrder.length === 0) next = dropGroup(next, id)
  }
  return next
}

export function groupOfTab(layout: WorkspaceLayout, tabId: string): TabGroup | null {
  return Object.values(layout.groups).find((g) => g.tabOrder.includes(tabId)) ?? null
}

/**
 * Brings a layout in line with the tabs that exist: new tabs join the focused group, the tab the
 * rest of the app last focused becomes active, and (once the host has listed everything) tabs that
 * are gone are dropped.
 */
export function reconcileLayout(
  layout: WorkspaceLayout,
  liveIds: string[],
  focusTabId: string | undefined,
  prune: boolean
): WorkspaceLayout {
  let next = layout
  // Repair a tree whose groups went missing (hand-edited or older storage).
  const leaves = leafGroupIds(next.root)
  if (leaves.some((id) => !next.groups[id]) || !next.groups[next.focusedGroupId]) {
    const valid = leaves.filter((id) => next.groups[id])
    if (valid.length === 0) next = emptyLayout()
    else {
      let root: LayoutNode | null = next.root
      for (const id of leaves) if (!next.groups[id] && root) root = removeLeaf(root, id)
      const groups = Object.fromEntries(valid.map((id) => [id, next.groups[id]!]))
      next = { root: root ?? { type: 'leaf', groupId: valid[0]! }, groups, focusedGroupId: valid[0]! }
    }
  }

  const live = new Set(liveIds)
  if (prune) {
    const dead = new Set(Object.values(next.groups).flatMap((g) => g.tabOrder.filter((id) => !live.has(id))))
    if (dead.size > 0) {
      const groups = Object.fromEntries(Object.entries(next.groups).map(([id, g]) => [id, withoutTabs(g, dead)]))
      next = collapseEmptyGroups({ ...next, groups })
    }
  }

  const placed = new Set(Object.values(next.groups).flatMap((g) => g.tabOrder))
  const added = liveIds.filter((id) => !placed.has(id))
  if (added.length > 0) {
    const focused = next.groups[next.focusedGroupId]!
    // As in VS Code, a new tab opens just right of the active one, and never among the pinned.
    const order = focused.tabOrder
    const active = focused.activeTabId ? order.indexOf(focused.activeTabId) : -1
    const at = active === -1 ? order.length : Math.max(active + 1, pinnedCount(order))
    let group: TabGroup = { ...focused, tabOrder: [...order.slice(0, at), ...added, ...order.slice(at)] }
    if (group.activeTabId === null) group = touch(group, added.at(-1)!)
    next = { ...next, groups: { ...next.groups, [group.id]: group } }
  }

  if (focusTabId && live.has(focusTabId)) {
    const owner = groupOfTab(next, focusTabId)
    if (owner && (owner.activeTabId !== focusTabId || next.focusedGroupId !== owner.id)) {
      next = { ...next, focusedGroupId: owner.id, groups: { ...next.groups, [owner.id]: touch(owner, focusTabId) } }
    }
  }
  return next
}

// ── Store actions ───────────────────────────────────────────────────────

// Every action takes a workspace id (or WINDOW_TABS) and works on the layout that workspace's tabs live in.

export function layoutFor(workspaceId: string): WorkspaceLayout {
  return state.layouts[tabScope(workspaceId)] ?? emptyLayout()
}

function setLayout(workspaceId: string, layout: WorkspaceLayout): void {
  const scope = tabScope(workspaceId)
  if (state.layouts[scope] === layout) return
  commit({ ...state, layouts: { ...state.layouts, [scope]: layout } })
}

/** Commits a reconciled layout only when it actually changed, so render-time reconciles stay quiet. */
export function storeReconciledLayout(workspaceId: string, layout: WorkspaceLayout): void {
  const current = state.layouts[tabScope(workspaceId)]
  if (current && JSON.stringify(current) === JSON.stringify(layout)) return
  setLayout(workspaceId, layout)
}

/**
 * The window's layout starts from the one the workspace last in front had, so an update to window
 * tabs opens on the tabs the person left.
 */
export function seedWindowLayout(fromWorkspaceId: string | null): void {
  const from = fromWorkspaceId ? state.layouts[fromWorkspaceId] : undefined
  if (state.layouts[WINDOW_TABS] || !from) return
  commit({ ...state, layouts: { ...state.layouts, [WINDOW_TABS]: from } })
}

export function activateInGroup(workspaceId: string, groupId: string, tabId: string): void {
  const layout = layoutFor(workspaceId)
  const group = layout.groups[groupId]
  if (!group) return
  setLayout(workspaceId, { ...layout, focusedGroupId: groupId, groups: { ...layout.groups, [groupId]: touch(group, tabId) } })
}

/** The pane opens `project` (docs/specs/project-panes.md); its tabs stay as they are. */
export function setPaneProject(workspaceId: string, groupId: string, project: ProjectRef | null): void {
  const layout = layoutFor(workspaceId)
  const group = layout.groups[groupId]
  if (!group || (group.project !== undefined && JSON.stringify(group.project) === JSON.stringify(project))) return
  setLayout(workspaceId, { ...layout, groups: { ...layout.groups, [groupId]: { ...group, project } } })
}

export function focusGroup(workspaceId: string, groupId: string): void {
  const layout = layoutFor(workspaceId)
  if (layout.focusedGroupId === groupId || !layout.groups[groupId]) return
  setLayout(workspaceId, { ...layout, focusedGroupId: groupId })
}

/** Takes tabs out of the layout; returns the tab the focused group shows afterwards. */
export function removeTabsFromLayout(workspaceId: string, ids: string[]): string | null {
  const layout = layoutFor(workspaceId)
  const gone = new Set(ids)
  const groups = Object.fromEntries(Object.entries(layout.groups).map(([id, g]) => [id, withoutTabs(g, gone)]))
  const next = collapseEmptyGroups({ ...layout, groups })
  setLayout(workspaceId, next)
  return next.groups[next.focusedGroupId]?.activeTabId ?? null
}

/** Moves a tab to a position in a group (reorder within a group, or move across groups). */
export function moveTab(workspaceId: string, tabId: string, targetGroupId: string, index: number): void {
  keepTab(tabId)
  const layout = layoutFor(workspaceId)
  const source = groupOfTab(layout, tabId)
  const target = layout.groups[targetGroupId]
  if (!source || !target) return
  const groups = { ...layout.groups }
  let insertAt = index
  // Pinned tabs stay before the rest, wherever either is dropped.
  const pinned = state.meta[tabId]?.pinned === true
  const slot = (order: string[]) => {
    const at = Math.max(0, Math.min(insertAt, order.length))
    const edge = pinnedCount(order)
    return pinned ? Math.min(at, edge) : Math.max(at, edge)
  }
  if (source.id === target.id) {
    const from = source.tabOrder.indexOf(tabId)
    if (from < index) insertAt -= 1
    const order = source.tabOrder.filter((id) => id !== tabId)
    order.splice(slot(order), 0, tabId)
    groups[target.id] = touch({ ...source, tabOrder: order }, tabId)
  } else {
    groups[source.id] = withoutTabs(source, new Set([tabId]))
    const order = [...target.tabOrder]
    order.splice(slot(order), 0, tabId)
    groups[target.id] = touch({ ...target, tabOrder: order }, tabId)
  }
  setLayout(workspaceId, collapseEmptyGroups({ ...layout, groups, focusedGroupId: target.id }))
}

/** Orca's "Move Tab to Split": the tab opens a new group beside the target group. */
export function splitWithTab(workspaceId: string, tabId: string, targetGroupId: string, side: SplitSide): void {
  keepTab(tabId)
  const layout = layoutFor(workspaceId)
  const source = groupOfTab(layout, tabId)
  if (!source || !layout.groups[targetGroupId]) return
  // Splitting a group's only tab beside itself would leave the original pane empty.
  if (source.id === targetGroupId && source.tabOrder.length <= 1) return
  const created = touch(newGroup([tabId]), tabId)
  const groups = { ...layout.groups, [source.id]: withoutTabs(source, new Set([tabId])), [created.id]: created }
  const root = insertBeside(layout.root, targetGroupId, created.id, side)
  setLayout(workspaceId, collapseEmptyGroups({ root, groups, focusedGroupId: created.id }))
}

export function canSplitTab(workspaceId: string, tabId: string): boolean {
  return (groupOfTab(layoutFor(workspaceId), tabId)?.tabOrder.length ?? 0) > 1
}

export function closeGroupLayout(workspaceId: string, groupId: string): void {
  setLayout(workspaceId, dropGroup(layoutFor(workspaceId), groupId))
}

export function setSplitRatio(workspaceId: string, path: string, ratio: number): void {
  const layout = layoutFor(workspaceId)
  setLayout(workspaceId, { ...layout, root: setRatioAt(layout.root, path ? path.split('.') : [], ratio) })
}

export function setTabMeta(tabId: string, patch: Partial<TabMeta>): void {
  if (patch.pinned) keepTab(tabId)
  const current = state.meta[tabId] ?? {}
  const merged: TabMeta = { ...current, ...patch }
  for (const key of Object.keys(merged) as (keyof TabMeta)[]) {
    if (merged[key] === undefined || merged[key] === null || merged[key] === '') delete merged[key]
  }
  const pinChanged = 'pinned' in patch && Boolean(current.pinned) !== Boolean(merged.pinned)
  commit({ ...state, meta: { ...state.meta, [tabId]: merged } })
  if (pinChanged) settlePinned(tabId)
}

/** How many tabs at the start of an order are pinned. */
function pinnedCount(order: string[]): number {
  const first = order.findIndex((id) => !state.meta[id]?.pinned)
  return first === -1 ? order.length : first
}

/**
 * Pinned tabs sit at the start of their group, as in VS Code: a tab pinned goes after the pinned
 * ones, a tab unpinned right after them.
 */
function settlePinned(tabId: string): void {
  const layouts = { ...state.layouts }
  let changed = false
  for (const [scope, layout] of Object.entries(state.layouts)) {
    const group = groupOfTab(layout, tabId)
    if (!group) continue
    const rest = group.tabOrder.filter((id) => id !== tabId)
    const tabOrder = [...rest]
    tabOrder.splice(pinnedCount(rest), 0, tabId)
    if (tabOrder.join('\n') === group.tabOrder.join('\n')) continue
    layouts[scope] = { ...layout, groups: { ...layout.groups, [group.id]: { ...group, tabOrder } } }
    changed = true
  }
  if (changed) commit({ ...state, layouts })
}

export function forgetTabMeta(ids: string[]): void {
  if (!ids.some((id) => state.meta[id])) return
  const meta = { ...state.meta }
  for (const id of ids) delete meta[id]
  commit({ ...state, meta })
}

/** Takes the chats' tabs away; the chats themselves stay. */
export function hideChats(ids: string[]): void {
  if (!ids.some((id) => state.open[id])) return
  const open = { ...state.open }
  for (const id of ids) delete open[id]
  commit({ ...state, open })
}

/** Gives a chat a tab; a no-op for one that has it. */
export function showChat(id: string): void {
  if (state.open[id]) return
  commit({ ...state, open: { ...state.open, [id]: true } })
}

/**
 * Storage from before chats were opened one by one: the chats that had a tab then keep it. `ids`
 * are the ones a host just listed in the workspaces the window was showing; null when there is
 * nothing to carry over.
 */
export function carryOverOpenChats(ids: string[]): void {
  if (!legacyHidden) return
  const hidden = legacyHidden
  const kept = ids.filter((id) => !hidden[id] && !state.open[id])
  if (kept.length > 0) commit({ ...state, open: { ...state.open, ...Object.fromEntries(kept.map((id) => [id, true as const])) } })
}

export function carriesOverOpenChats(): boolean {
  return legacyHidden !== null
}

/** The preview tab among the tabs `workspaceId`'s live in, if there is one. */
export function previewTabOf(workspaceId: string): string | null {
  return state.preview[tabScope(workspaceId)] ?? null
}

export function setPreviewTab(workspaceId: string, tabId: string | null): void {
  const scope = tabScope(workspaceId)
  if ((state.preview[scope] ?? null) === tabId) return
  const { [scope]: _old, ...rest } = state.preview
  commit({ ...state, preview: tabId ? { ...rest, [scope]: tabId } : rest })
}

/** The tab stays: the person worked in it (sent a message, moved it, pinned it, opened it by name). */
export function keepTab(tabId: string): void {
  const scope = Object.keys(state.preview).find((key) => state.preview[key] === tabId)
  if (scope === undefined) return
  const { [scope]: _kept, ...preview } = state.preview
  commit({ ...state, preview })
}

export function pushClosedTab(workspaceId: string, entry: ClosedTab): void {
  const scope = tabScope(workspaceId)
  const list = [{ workspaceId, ...entry }, ...(state.closed[scope] ?? [])].slice(0, MAX_CLOSED)
  commit({ ...state, closed: { ...state.closed, [scope]: list } })
}

export function popClosedTab(workspaceId: string): ClosedTab | null {
  const scope = tabScope(workspaceId)
  const [entry, ...rest] = state.closed[scope] ?? []
  if (!entry) return null
  commit({ ...state, closed: { ...state.closed, [scope]: rest } })
  return entry
}

/** Puts a tab at a slot in a group, falling back to the focused group when that one is gone. */
export function placeTab(workspaceId: string, tabId: string, preferredGroupId: string, index: number): void {
  const layout = layoutFor(workspaceId)
  const kept = Boolean(layout.groups[preferredGroupId])
  const groupId = kept ? preferredGroupId : layout.focusedGroupId
  // The old slot means nothing in another group; the tab goes last there.
  if (!kept) index = Number.MAX_SAFE_INTEGER
  if (groupOfTab(layout, tabId)) moveTab(workspaceId, tabId, groupId, index)
  else {
    const group = layout.groups[groupId]
    if (!group) return
    const order = [...group.tabOrder]
    order.splice(Math.min(index, order.length), 0, tabId)
    setLayout(workspaceId, {
      ...layout,
      focusedGroupId: groupId,
      groups: { ...layout.groups, [groupId]: touch({ ...group, tabOrder: order }, tabId) }
    })
  }
}

/** A terminal tab whose leader pane closed takes the next pane's id, keeping its slot, focus and title. */
export function renameTab(workspaceId: string, oldId: string, newId: string): void {
  const scope = tabScope(workspaceId)
  const layout = state.layouts[scope]
  const swap = (id: string) => (id === oldId ? newId : id)
  const layouts = layout
    ? {
        ...state.layouts,
        [scope]: {
          ...layout,
          groups: Object.fromEntries(
            Object.entries(layout.groups).map(([id, g]) => [
              id,
              {
                ...g,
                tabOrder: g.tabOrder.map(swap),
                recentTabIds: g.recentTabIds.map(swap),
                activeTabId: g.activeTabId === null ? null : swap(g.activeTabId)
              }
            ])
          )
        }
      }
    : state.layouts
  const { [oldId]: moved, ...meta } = state.meta
  commit({ ...state, layouts, meta: moved ? { ...meta, [newId]: moved } : meta })
}

/** The group drawn at the tree's top-right corner, which carries the strip's trailing controls. */
export function topRightGroupId(node: LayoutNode): string {
  if (node.type === 'leaf') return node.groupId
  return topRightGroupId(node.direction === 'horizontal' ? node.second : node.first)
}
