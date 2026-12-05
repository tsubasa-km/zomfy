// arch-exception: docs/decisions/projects-open-as-panes.md
// The saved-layout migration (docs/specs/project-panes.md, "Migration of saved layouts"; plan leaf P6a):
// once, each pane of a v1 layout (`zomfy.tab-layout.v1`) takes the project of the tab it showed in front,
// by the v1 rule (docs/specs/panes-as-workspaces.md), and the tabs it was hiding move into their projects'
// memory, so the window looks as it did. This is the one place that may still read the old front tab
// (R12's exception, accepted 2026-12-06). Pure: the caller says which folder each tab is in and which
// project each folder is in. Nothing reads its result yet (plan leaf P6c).

import type { ProjectRef } from '@/features/projects'

/** A v1 layout as it is saved (stores/tab-layout-store.ts at the time of v1). */
export type SavedLayoutNode =
  | { type: 'leaf'; groupId: string }
  | { type: 'split'; direction: 'horizontal' | 'vertical'; first: SavedLayoutNode; second: SavedLayoutNode; ratio?: number }

export interface SavedTabGroup {
  id: string
  tabOrder: string[]
  activeTabId: string | null
  /** Oldest -> most recent. */
  recentTabIds: string[]
}

export interface SavedLayout {
  root: SavedLayoutNode
  groups: Record<string, SavedTabGroup>
  focusedGroupId: string
}

/** A v2 pane: a v1 group with the project it opens. */
export interface PaneGroup extends SavedTabGroup {
  project: ProjectRef | null
}

export interface PaneLayout {
  root: SavedLayoutNode
  groups: Record<string, PaneGroup>
  focusedGroupId: string
}

/** What a project remembers of its last pane (docs/specs/project-panes.md, "A project remembers its tabs"). */
export interface RememberedTabs {
  project: ProjectRef | null
  tabOrder: string[]
  activeTabId: string | null
}

export interface MigrationInput {
  /** v1 layouts by scope: the main window's ('window') or a workspace's (a pop-out window, the floating panel). */
  layouts: Record<string, SavedLayout>
  /** The main window's scope key. */
  windowScope: string
  /** The folder (workspace id) a tab belongs to; null for a tab of none (a browser tab, the New thread tab with no place). */
  folderOfTab: (tabId: string) => string | null
  /**
   * The project of a folder: a ref, null for a folder of no project (a quick thread's), undefined for a
   * folder the window does not know now (its host not back): such a tab belongs to no project and stays.
   */
  projectOfFolder: (folderId: string) => ProjectRef | null | undefined
  /** Whether two refs name the same project (features/projects' sameProject, over the catalog). */
  sameProject: (a: ProjectRef | null, b: ProjectRef | null) => boolean
}

export interface MigrationResult {
  layouts: Record<string, PaneLayout>
  /** Each project's remembered tabs, from the tabs panes were hiding; at most one entry per project. */
  memory: RememberedTabs[]
}

/** A tab's project: a ref or null (No project) when known; undefined for a tab of no project set. */
type TabProject = { project: ProjectRef | null } | undefined

function leaves(node: SavedLayoutNode): string[] {
  return node.type === 'leaf' ? [node.groupId] : [...leaves(node.first), ...leaves(node.second)]
}

export function migrateLayouts(input: MigrationInput): MigrationResult {
  const { sameProject } = input
  const projectOfTab = (tabId: string): TabProject => {
    const folder = input.folderOfTab(tabId)
    if (folder === null) return undefined
    const project = input.projectOfFolder(folder)
    return project === undefined ? undefined : { project }
  }
  const memory: RememberedTabs[] = []
  const remember = (entry: RememberedTabs) => {
    // The focused pane is migrated first, then the others in reading order: the first to fill a project's
    // memory keeps it.
    if (!memory.some((m) => sameProject(m.project, entry.project))) memory.push(entry)
  }

  const layouts: Record<string, PaneLayout> = {}
  for (const [scope, layout] of Object.entries(input.layouts)) {
    const order = leaves(layout.root)
    const migrateOrder = [layout.focusedGroupId, ...order.filter((id) => id !== layout.focusedGroupId)].filter((id) => layout.groups[id])
    const groups: Record<string, PaneGroup> = {}
    for (const groupId of migrateOrder) {
      const group = layout.groups[groupId]!
      if (scope !== input.windowScope) {
        // A pop-out window's or the floating panel's tabs are one folder's: every pane takes its project.
        groups[groupId] = { ...group, project: input.projectOfFolder(scope) ?? null }
        continue
      }
      const project = frontProject(group, projectOfTab)
      const stays = (tabId: string) => {
        const of = projectOfTab(tabId)
        return of === undefined || sameProject(of.project, project)
      }
      const hidden = group.tabOrder.filter((id) => !stays(id))
      for (const other of groupByProject(hidden, projectOfTab, sameProject)) {
        const recent = group.recentTabIds.filter((id) => other.tabOrder.includes(id))
        remember({ project: other.project, tabOrder: other.tabOrder, activeTabId: recent.at(-1) ?? other.tabOrder[0] ?? null })
      }
      groups[groupId] = {
        ...group,
        tabOrder: group.tabOrder.filter(stays),
        recentTabIds: group.recentTabIds.filter(stays),
        activeTabId: group.activeTabId !== null && stays(group.activeTabId) ? group.activeTabId : null,
        project
      }
    }
    // Groups not in the tree (left over) keep their place in the record, with no project.
    for (const [groupId, group] of Object.entries(layout.groups)) groups[groupId] ??= { ...group, project: null }
    layouts[scope] = { root: layout.root, groups: orderLike(layout.groups, groups), focusedGroupId: layout.focusedGroupId }
  }
  return { layouts, memory }
}

/**
 * The v1 rule for the project a pane works in: its front tab's; for a front tab of no set, its most
 * recently shown tab that has one, then its other tabs in strip order; else No project.
 */
function frontProject(group: SavedTabGroup, projectOfTab: (tabId: string) => TabProject): ProjectRef | null {
  const front = group.activeTabId !== null ? projectOfTab(group.activeTabId) : undefined
  if (front) return front.project
  const order = [...new Set([...group.recentTabIds.slice().reverse(), ...group.tabOrder])]
  for (const id of order) {
    const of = projectOfTab(id)
    if (of) return of.project
  }
  return null
}

function groupByProject(
  tabIds: string[],
  projectOfTab: (tabId: string) => TabProject,
  sameProject: (a: ProjectRef | null, b: ProjectRef | null) => boolean
): { project: ProjectRef | null; tabOrder: string[] }[] {
  const out: { project: ProjectRef | null; tabOrder: string[] }[] = []
  for (const id of tabIds) {
    const project = projectOfTab(id)!.project
    const entry = out.find((e) => sameProject(e.project, project))
    if (entry) entry.tabOrder.push(id)
    else out.push({ project, tabOrder: [id] })
  }
  return out
}

/** `groups` in the key order of `like`, so the saved record keeps its order. */
function orderLike<T>(like: Record<string, unknown>, groups: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.keys(like).map((id) => [id, groups[id]!]))
}
