// The New thread tabs (docs/specs/project-panes.md, "The New thread tab"; plan leaf P10): each pane may
// have one, starting in the pane's project at its tools' folder. This coordinator opens a pane's, which
// reads the layout and the pane's project and writes the layout and the New thread tabs.

import { allFolders, getState, selectTab, setDashboardOpen, setFrontTab } from '@/session-store'
import type { ProjectRef } from '@/features/projects'
import { THIS_WINDOW } from '@/lib/layout-key'
import { readStored, writeStored } from '@/shared/persistence'
import { layoutFor, placeTab, renameTab } from '@/features/layout'
import { WINDOW_TABS } from '@/lib/window-role'
import type { ChatAgentId } from '@zomfy/protocol'
import { getStartTabs, isStartTab, newStartTabId, setStartTab, type StartTab } from '@/stores/start-tab-store'
import { openWorkflows } from '@/stores/workflows-store'
import { paneToolsFolder } from './pane-projects'

/** The folder's project; null for a folder of none, or one the window does not know. */
function projectOfFolder(folderId: string): ProjectRef | null {
  const folder = allFolders().find((w) => w.id === folderId)
  return folder?.projectId ? { hostId: folder.hostId, projectId: folder.projectId } : null
}

/**
 * Brings the focused pane's New thread tab to the front, making one when the pane has none: it starts in
 * the pane's project at its tools' folder, or, with `at`, in that folder (and its project) or that project.
 * Returns the tab's id.
 */
export function openStartTab(at?: StartAt): string {
  const layout = layoutFor(THIS_WINDOW)
  const paneId = layout.focusedGroupId
  const placed = Boolean(layout.groups[paneId]?.tabOrder.some(isStartTab))
  const id = startTabOf(paneId, at)
  if (!placed) placeTab(THIS_WINDOW, id, paneId, Number.MAX_SAFE_INTEGER)
  // Nothing hides it: the Workflows page and the dashboard step aside.
  openWorkflows(null)
  setDashboardOpen(false)
  selectTab(null, id)
  return id
}

/**
 * The focused pane's New thread tab for a new chat in `folderId` (the pane's "+"). An agent's own entry
 * starts that agent in this tab only: the next New thread starts with the usual agent.
 */
export function openNewChatTab(folderId: string | null, agent?: ChatAgentId): string {
  return openStartTab(agent ? { folderId, agent } : folderId ? { folderId } : undefined)
}

/**
 * Where a New thread tab is asked to start: a folder (and its project), or a project; `agent` when it was
 * opened for one agent, which then starts this tab's thread only.
 */
export type StartAt = { folderId?: string | null; project?: ProjectRef | null; agent?: ChatAgentId }

/**
 * The New thread tab of the pane `paneId` of this window, made (not placed) when it has none; `at` sets where
 * it starts. Opened again without an agent, it starts with the usual one. Returns its id.
 */
export function startTabOf(paneId: string, at?: StartAt): string {
  const pane = layoutFor(THIS_WINDOW).groups[paneId]
  const own = pane?.tabOrder.find(isStartTab)
  const id = own ?? newStartTabId()
  if (at || !own) setStartTab(id, startOf(pane ? paneId : null, pane?.project ?? null, at))
  else if (getStartTabs()[id]?.agent) setStartTab(id, { agent: undefined })
  return id
}

function startOf(paneId: string | null, paneProject: ProjectRef | null, at?: StartAt): StartTab {
  const agent = at?.agent
  if (at?.folderId) return { folderId: at.folderId, project: projectOfFolder(at.folderId), agent }
  if (at && at.project !== undefined) return { folderId: null, project: at.project, agent }
  return { folderId: paneId ? paneToolsFolder(paneId) : null, project: paneProject, agent }
}

/**
 * Once, in the main window: the one New thread tab older versions kept (`startTab` in 'zomfy.layout.v1', its
 * project as `startProject` in 'zomfy.sidebar.v1') becomes a pane's, and both old entries are removed.
 */
export function moveOldStartTab(): void {
  const layoutKey = 'zomfy.layout.v1'
  const sidebarKey = 'zomfy.sidebar.v1'
  const { startTab, ...layout } = readStored<Record<string, unknown> & { startTab?: { open?: boolean; 'workspaceId'?: string | null } }>(layoutKey, {})
  const { startProject, ...sidebar } = readStored<Record<string, unknown> & { startProject?: string | null }>(sidebarKey, {})
  if (startTab === undefined && startProject === undefined) return
  if (startTab?.open) {
    const id = newStartTabId()
    const cut = startProject ? startProject.lastIndexOf(':') : -1
    const project = startProject && cut > 0 ? { hostId: startProject.slice(0, cut), projectId: startProject.slice(cut + 1) } : null
    // The window layout saved before plan leaf V1, by its stored key.
    const folderId = startTab['workspaceId'] ?? null
    setStartTab(id, { folderId, project: folderId ? null : project })
    renameTab(WINDOW_TABS, 'start', id)
    if (getState().frontTabByKey[WINDOW_TABS] === 'start') setFrontTab(WINDOW_TABS, id)
  }
  writeStored(layoutKey, layout)
  writeStored(sidebarKey, sidebar)
}
