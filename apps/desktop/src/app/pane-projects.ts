// Which project each pane of this window (the main one or a pane window) opens (docs/specs/project-panes.md; plan leaves P6c, P7).
// A pane keeps its project with the layout; this coordinator gives one to a pane that has none yet (a v1
// layout, a new split) by the saved-layout migration, and finds or makes the pane a thread or a project
// opens in. It reads the threads, the folders and the catalog, and writes the layout and the projects'
// remembered tabs.

import { allFolders, floatingFolderId, getState, inWindowTabs } from '@/session-store'
import { getThread, placeOfThread, projectOfThread, type ThreadRecord } from '@/features/threads'
import { sameProject, type ProjectRef } from '@/features/projects'
import { migrateLayouts, rememberProjectTabs, takeRememberedTabs } from '@/features/layout'
import { getProjectCatalog } from '@/stores/project-catalog-store'
import { WINDOW_ID } from '@/lib/window-role'
import { THIS_WINDOW } from '@/lib/layout-key'
import type { CatalogProject, Folder } from '@zomfy/protocol'
import { groupOfTab, insertPane, layoutFor, placeTab, setPaneProject, storeReconciledLayout } from '@/features/layout'
import { leafGroupIds, type SplitSide } from '@/features/layout'

const same = (a: ProjectRef | null, b: ProjectRef | null) => sameProject(a, b, getProjectCatalog())

/** A folder's project: a ref, null for a folder of no project, undefined for one not in this window now. */
function projectOfFolder(folderId: string): ProjectRef | null | undefined {
  const folder = allFolders().find((w) => w.id === folderId)
  // A pane window holds tabs of any folder; the main window those not in the floating panel or a pop-out.
  if (!folder || (WINDOW_ID === null && !inWindowTabs(folderId))) return undefined
  return folder.projectId ? { hostId: folder.hostId, projectId: folder.projectId } : null
}

/**
 * Gives every pane of the window that has no project yet the project of the tab it shows in front, as the
 * saved-layout migration does (`folderOfTab`: the folder each of the window's tabs is in); the tabs of
 * other projects it holds go into their projects' memory. Called once the hosts have listed their tabs.
 */
export function adoptPaneProjects(folderOfTab: (tabId: string) => string | null): void {
  const layout = layoutFor(THIS_WINDOW)
  const missing = Object.values(layout.groups).filter((g) => g.project === undefined)
  if (missing.length === 0) return
  const { layouts, memory } = migrateLayouts({
    layouts: { [THIS_WINDOW]: { ...layout, groups: Object.fromEntries(missing.map((g) => [g.id, g])) } },
    windowScope: THIS_WINDOW,
    folderOfTab,
    projectOfFolder,
    sameProject: same
  })
  for (const entry of memory) rememberProjectTabs(entry, same, true)
  storeReconciledLayout(THIS_WINDOW, { ...layout, groups: { ...layout.groups, ...layouts[THIS_WINDOW]!.groups } })
}

/** The folder of a tab the window knows by id: a thread's, a terminal's, an editor tab's. */
function folderOfKnownTab(tabId: string): string | null {
  const s = getState()
  const thread = getThread(tabId)
  if (thread) return placeOfThread(thread).folderId
  return s.terminals.find((t) => t.id === tabId)?.folderId ?? s.editorTabs.find((t) => t.id === tabId)?.folderId ?? null
}

/**
 * Where a thread or a project opened from the sidebar goes (docs/specs/project-panes.md, "Opening a thread
 * from the sidebar"): a tab already in a pane stays there (the layout focuses it); else a pane of its
 * project takes the focus; else the focused pane opens the project, keeping its tabs, and when it has none
 * of the project's tabs the project's remembered tabs come back into it.
 */
export function openProjectPane(project: ProjectRef | null, tabId?: string): void {
  const layout = layoutFor(THIS_WINDOW)
  if (tabId && groupOfTab(layout, tabId)) return
  const own = leafGroupIds(layout.root)
    .map((id) => layout.groups[id])
    .find((g) => g !== undefined && g.project !== undefined && same(g.project, project))
  if (own) {
    if (layout.focusedGroupId !== own.id) storeReconciledLayout(THIS_WINDOW, { ...layout, focusedGroupId: own.id })
    return
  }
  const focused = layout.groups[layout.focusedGroupId]
  if (!focused) return
  setPaneProject(THIS_WINDOW, focused.id, project)
  const holds = focused.tabOrder.some((id) => {
    const folder = folderOfKnownTab(id)
    const of = folder === null ? undefined : projectOfFolder(folder)
    return of !== undefined && same(of, project)
  })
  if (holds) return
  const back = takeRememberedTabs(project, same)
  for (const id of back?.tabOrder ?? []) placeTab(THIS_WINDOW, id, focused.id, Number.MAX_SAFE_INTEGER)
}

/** openProjectPane for a thread of this window. */
export function openThreadPane(threadId: string): void {
  const thread = getThread(threadId)
  if (thread) openProjectPane(projectOfThread(thread), threadId)
}

/**
 * The pane's header menu opens `project` in the pane (docs/specs/project-panes.md, "The header row"): its
 * tabs of the old project go into that project's memory and leave it, the new project's remembered tabs
 * come in, and tabs of other projects stay.
 */
export function switchPaneProject(groupId: string, project: ProjectRef | null): void {
  const layout = layoutFor(THIS_WINDOW)
  const group = layout.groups[groupId]
  if (!group || (group.project !== undefined && same(group.project, project))) return
  const old = group.project ?? null
  const ofOld = (id: string) => {
    const folder = folderOfKnownTab(id)
    const of = folder === null ? undefined : projectOfFolder(folder)
    return of !== undefined && same(of, old)
  }
  const leaving = group.tabOrder.filter(ofOld)
  rememberProjectTabs({ project: old, tabOrder: leaving, activeTabId: group.recentTabIds.filter(ofOld).at(-1) ?? leaving[0] ?? null }, same)
  const back = takeRememberedTabs(project, same)
  const gone = new Set(leaving)
  const tabOrder = [...group.tabOrder.filter((id) => !gone.has(id)), ...(back?.tabOrder ?? [])]
  const recentTabIds = [...group.recentTabIds.filter((id) => !gone.has(id) && !back?.tabOrder.includes(id)), ...(back?.activeTabId ? [back.activeTabId] : [])]
  const activeTabId = back?.activeTabId ?? (group.activeTabId !== null && !gone.has(group.activeTabId) ? group.activeTabId : (recentTabIds.at(-1) ?? null))
  storeReconciledLayout(THIS_WINDOW, { ...layout, focusedGroupId: groupId, groups: { ...layout.groups, [groupId]: { ...group, tabOrder, recentTabIds, activeTabId, project } } })
}

/**
 * The header menu's `Split right` (docs/specs/project-panes.md, "The header row"): a new pane of the pane's
 * project opens on its right, bringing back the tabs the project remembers.
 */
export function splitPaneRight(groupId: string): void {
  const group = layoutFor(THIS_WINDOW).groups[groupId]
  if (group) openProjectBeside(groupId, group.project ?? null, 'right')
}

/** A new pane of `project` on `side` of the pane `groupId`, bringing back the tabs the project remembers. */
function openProjectBeside(groupId: string, project: ProjectRef | null, side: SplitSide): void {
  const back = takeRememberedTabs(project, same)
  insertPane(THIS_WINDOW, groupId, side, { project, tabIds: back?.tabOrder ?? [], activeTabId: back?.activeTabId ?? null })
}

/**
 * A project card dropped on a pane (docs/specs/project-drag-to-panes.md): on its middle or tab row (`side`
 * null) the pane opens the project as its header menu does; on an edge a new pane of the project opens there.
 * The pane's own project changes nothing.
 */
export function dropProjectOnPane(groupId: string, project: ProjectRef, side: SplitSide | null): void {
  if (side === null) switchPaneProject(groupId, project)
  else openProjectBeside(groupId, project, side)
}

/**
 * What a project pane's tools act on (docs/specs/project-panes.md, "The tools' folder"): the folder of the
 * pane's project's thread in front, else of the one last in front (`ids`: the front tab, then the pane's
 * tabs from the most recently shown), else the project's main checkout on the host the pane names it by.
 * Only threads of the pane's project move it; No project has none.
 */
export function toolsFolderFrom(
  project: ProjectRef | null,
  ids: readonly (string | null)[],
  threadOf: (id: string) => ThreadRecord | undefined,
  catalog: readonly CatalogProject[],
  folders: readonly (Folder & { hostId: string })[]
): string | null {
  if (project === null) return null
  for (const id of ids) {
    const thread = id ? threadOf(id) : undefined
    if (thread && sameProject(projectOfThread(thread), project, catalog)) return placeOfThread(thread).folderId
  }
  const here = folders.filter((w) => w.hostId === project.hostId && w.projectId === project.projectId)
  return (here.find((w) => w.isPrimary) ?? here[0])?.id ?? null
}

/** The tools' folder of a pane of this window that has a project; null for none. */
export function paneToolsFolder(groupId: string): string | null {
  const group = layoutFor(THIS_WINDOW).groups[groupId]
  if (!group || group.project === undefined) return null
  return toolsFolderFrom(group.project, [group.activeTabId, ...group.recentTabIds.slice().reverse()], getThread, getProjectCatalog(), allFolders())
}

/**
 * Where the keyboard's pane commands act (docs/specs/project-panes.md, "What the pane's project does",
 * Keyboard): the focused pane's tools' folder in the main window and a pane window; in the floating panel
 * while focus is in it, and in a pop-out window the old way (one folder each until plan leaves W5 and W6),
 * that folder.
 */
export function focusedPaneToolsFolder(): string | null {
  const floating = floatingFolderId()
  if (floating && getState().floating.open && document.activeElement?.closest('[data-floating-workspace]')) return floating
  return paneToolsFolder(layoutFor(THIS_WINDOW).focusedGroupId)
}
