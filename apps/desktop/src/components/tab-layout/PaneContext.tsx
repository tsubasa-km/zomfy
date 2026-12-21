import { useMemo } from 'react'
import { allFolders, floatingFolderId, isFloating, useStore } from '@/session-store'
import { holdsProjectPanes, layoutKeyOf } from '@/lib/layout-key'
import { useTabLayout } from '@/features/layout'
import { FLOATING_TABS, WINDOW_TABS } from '@/lib/window-role'
import { leafGroupIds } from '@/features/layout'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import type { ProjectRef } from '@/features/projects'
import { toolsFolderFrom } from '@/app/pane-projects'
import { tabFolderId, type Tab } from './tab-model'

// What a split pane opens and what its tools act on (docs/specs/project-panes.md): the project stored
// with the pane, and the tools' folder worked out from the pane's own tabs. Nothing here follows the tab in
// front for the pane's project or for the tabs it shows (rule R12).

/**
 * What a pane's tools act on, as one value (docs/refactor/plan/project-panes.md, leaf P3): the layout and
 * group it is, its project and the folder its tools use.
 */
export interface PaneValue {
  /** The tab layout's workspace argument (WINDOW_TABS for the main window). */
  layoutKey: string
  groupId: string
  /**
   * The project the pane opens; null for No project; undefined while a pane of the window has none yet
   * (a v1 layout before the hosts listed their tabs, a split just made: WorkspaceTabs gives it one).
   */
  project?: ProjectRef | null
  /** The folder (workspace id) the pane's `+`, pins, commands and sidebar act on; null for none. */
  toolsFolder: string | null
}

/**
 * The pane's value; it shows all its tabs. A pane of the main window or a pane window opens the project
 * stored with it; a pop-out window's (the old way) opens its folder's project, its tools on that folder; the
 * floating panel opens none, its tools on the floating folder of its front tab's host.
 */
export function usePane(layoutKey: string, groupId: string, tabs: Tab[], activeId: string | null): { pane: PaneValue; shown: Tab[] } {
  const scope = layoutKeyOf(layoutKey)
  const inWindow = holdsProjectPanes(scope)
  const stored = useTabLayout((s) => (inWindow ? s.layouts[scope]?.groups[groupId]?.project : undefined))
  const recent = useTabLayout((s) => s.layouts[scope]?.groups[groupId]?.recentTabIds)
  const catalog = useProjectCatalog()
  // The floating panel has no project (docs/specs/floating-panel-without-project.md); a pop-out window's is its folder's.
  const floatingPanel = scope === FLOATING_TABS
  const ownHost = useStore((s) => (inWindow || floatingPanel ? null : (allFolders(s).find((w) => w.id === layoutKey)?.hostId ?? null)))
  const ownProject = useStore((s) => (inWindow || floatingPanel ? null : (allFolders(s).find((w) => w.id === layoutKey)?.projectId ?? null)))
  const project: ProjectRef | null | undefined = inWindow ? stored : ownHost && ownProject ? { hostId: ownHost, projectId: ownProject } : null
  const toolsFolder = useStore((s) => {
    // In the floating panel, the floating folder of the front tab's host, else this computer's.
    if (floatingPanel) {
      const front = tabs.find((tab) => tab.id === activeId)
      const folder = front ? tabFolderId(front) : null
      return folder && isFloating(folder, s) ? folder : floatingFolderId(s)
    }
    if (!inWindow) return layoutKey
    if (stored === undefined) return null
    const threads = new Map(tabs.flatMap((tab) => (tab.kind === 'chat' ? [[tab.id, tab.session] as const] : [])))
    return toolsFolderFrom(stored, [activeId, ...(recent ?? []).slice().reverse()], (id) => threads.get(id), catalog, allFolders(s))
  })
  const projectKey = project === undefined ? undefined : JSON.stringify(project)
  const pane = useMemo<PaneValue>(
    () => ({ layoutKey, groupId, project: projectKey === undefined ? undefined : (JSON.parse(projectKey) as ProjectRef | null), toolsFolder }),
    [layoutKey, groupId, projectKey, toolsFolder]
  )
  return { pane, shown: tabs }
}

/** A project's key for the sidebar's marks: `host:project`, or 'none' for No project. */
const projectKeyOf = (project: ProjectRef | null) => (project ? `${project.hostId}:${project.projectId}` : 'none')

/**
 * The projects the window's panes open (docs/specs/threads-under-projects.md: the sidebar marks their
 * cards), as keys, and the focused pane's; read from the panes' stored projects.
 */
export function useOpenPaneProjects(): { open: Set<string>; focused: string | null } {
  const key = useTabLayout((s) => {
    const layout = s.layouts[WINDOW_TABS]
    if (!layout) return ''
    const open = leafGroupIds(layout.root).flatMap((id) => {
      const project = layout.groups[id]?.project
      return project === undefined ? [] : [projectKeyOf(project)]
    })
    const focused = layout.groups[layout.focusedGroupId]?.project
    return `${focused === undefined ? '' : projectKeyOf(focused)}\n${[...new Set(open)].sort().join(' ')}`
  })
  return useMemo(() => {
    const [focused = '', open = ''] = key.split('\n')
    return { open: new Set(open.split(' ').filter(Boolean)), focused: focused || null }
  }, [key])
}
