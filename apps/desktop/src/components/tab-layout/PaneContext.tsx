import { useEffect, useMemo } from 'react'
import { allWorkspaces, inWindowTabs, startTabSetOf, useStore } from '@/session-store'
import { tabScope, useTabLayout, WINDOW_TABS } from '@/stores/tab-layout-store'
import { createExternalStore } from '@/stores/external-store'
import { useSidebarStore } from '@/stores/sidebar-store'
import { contextOfSet, NO_PROJECT_SET, paneTabSet, resolvePaneContext, workspaceSet } from '@/lib/pane-context'
import { tabWorkspaceId, type WorkspaceTab } from './workspace-tab-model'
import { sameProject, type ProjectRef } from '@/features/projects'
import { placeOfThread, projectOfThread } from '@/features/threads'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import type { CatalogProject, Workspace } from '@zomfy/protocol'

// The set a split pane shows and the workspace it works in (docs/specs/panes-as-workspaces.md): the
// set of the tab it has in front (a project's workspace, or no project), else the last one it had.

/** The last set of each pane of the window while it is open, by layout scope and group id. */
const lastSet = new Map<string, string>()

/**
 * The set each workspace of the window belongs to, by workspace id: its own for a project's, the
 * no-project set for a quick thread's. Read from a string, so a fresh list of the same ones
 * re-renders nothing.
 */
function useWorkspaceSets(): Map<string, string> {
  const known = useStore((s) =>
    allWorkspaces(s)
      .flatMap((w) => {
        const set = workspaceSet(w, inWindowTabs(w.id, s))
        return set ? [`${w.id}=${set}`] : []
      })
      .join(' ')
  )
  return useMemo(() => new Map(known.split(' ').filter(Boolean).map((pair) => pair.split('=') as [string, string])), [known])
}

/** The set a tab belongs to: a browser tab none, the New thread tab where it starts, the rest their workspace's. */
function tabSet(tab: WorkspaceTab, startSet: string | null, sets: Map<string, string>): string | null {
  if (tab.kind === 'browser') return null
  if (tab.kind === 'start') return startSet
  const workspace = tabWorkspaceId(tab)
  return workspace ? (sets.get(workspace) ?? null) : null
}

/**
 * The pane's context, null for none. `layoutKey` is the tab layout's workspace argument:
 * WINDOW_TABS (or any workspace of the window) for the main window, whose panes each work it out;
 * a pop-out's or the floating panel's workspace, which is every one of its panes' context.
 */
export function usePaneContext(layoutKey: string, groupId: string, tabs: WorkspaceTab[], activeId: string | null): string | null {
  return usePaneSet(layoutKey, groupId, tabs, activeId).context
}

/**
 * The pane's set (a workspace id, NO_PROJECT_SET or null), its context (the set's workspace) and the
 * tabs it shows: its set's and those of no set (docs/specs/panes-as-workspaces.md). The front tab is
 * always among them.
 */
export function usePaneSet(
  layoutKey: string,
  groupId: string,
  tabs: WorkspaceTab[],
  activeId: string | null
): { set: string | null; context: string | null; shown: WorkspaceTab[] } {
  const scope = tabScope(layoutKey)
  const recent = useTabLayout((s) => s.layouts[scope]?.groups[groupId]?.recentTabIds)
  const startProject = useSidebarStore((s) => s.startProject)
  const startSet = useStore((s) => startTabSetOf(s, startProject))
  const sets = useWorkspaceSets()
  const key = `${scope}:${groupId}`
  const carries = useMemo(() => {
    const known = new Set(sets.values())
    return (id: string) => id === NO_PROJECT_SET || known.has(id)
  }, [sets])
  const set = useMemo(() => {
    if (scope !== WINDOW_TABS) return layoutKey
    const byId = new Map(tabs.map((tab) => [tab.id, tab]))
    const active = activeId ? byId.get(activeId) : undefined
    // Most recently shown first, then the tabs never shown, in strip order.
    const order = [...new Set([...(recent ?? []).slice().reverse(), ...tabs.map((tab) => tab.id)])]
    const others = order.flatMap((id) => (id === activeId || !byId.has(id) ? [] : [tabSet(byId.get(id)!, startSet, sets)]))
    return resolvePaneContext({ front: active ? tabSet(active, startSet, sets) : null, last: lastSet.get(key), others }, carries)
  }, [scope, layoutKey, tabs, activeId, recent, startSet, sets, carries, key])
  useEffect(() => {
    if (scope === WINDOW_TABS && set) lastSet.set(key, set)
  }, [scope, key, set])
  const shown = useMemo(
    () => (scope === WINDOW_TABS ? paneTabSet(tabs, (tab) => tabSet(tab, startSet, sets), set, carries) : tabs),
    [scope, tabs, startSet, sets, set, carries]
  )
  const context = scope === WINDOW_TABS ? contextOfSet(set) : set
  return useMemo(() => ({ set, context, shown }), [set, context, shown])
}

/**
 * What a pane's tools act on, as one value (docs/refactor/plan/project-panes.md, leaf P3): the layout and
 * group it is, its project, the folder its tools use and the set it shows. Today it is worked out from the
 * pane's tabs (usePaneSet); leaf P6c stores the project instead and keeps this shape.
 */
export interface PaneValue {
  /** The tab layout's workspace argument (WINDOW_TABS for the main window). */
  layoutKey: string
  groupId: string
  /** The project of the folder the tools use; null for none or no project. */
  project: ProjectRef | null
  /** The folder (workspace id) the pane's `+`, pins, commands and sidebar act on; null for none. */
  toolsFolder: string | null
  /** The set the pane shows: a workspace id, NO_PROJECT_SET, or null. */
  set: string | null
}

/** The pane's value and the tabs it shows (docs/specs/panes-as-workspaces.md until project panes are built). */
export function usePane(
  layoutKey: string,
  groupId: string,
  tabs: WorkspaceTab[],
  activeId: string | null
): { pane: PaneValue; shown: WorkspaceTab[] } {
  const scope = tabScope(layoutKey)
  const legacy = usePaneSet(layoutKey, groupId, tabs, activeId)
  // A pane of the window opens the project stored with it (docs/specs/project-panes.md); until it has one
  // (a v1 layout, a new split: WorkspaceTabs gives it its front tab's), and in a pop-out window or the
  // floating panel, it works as before.
  const stored = useTabLayout((s) => (scope === WINDOW_TABS ? s.layouts[scope]?.groups[groupId]?.project : undefined))
  const recent = useTabLayout((s) => s.layouts[scope]?.groups[groupId]?.recentTabIds)
  const catalog = useProjectCatalog()
  const owned = stored !== undefined
  const toolsFolder = useStore((s) => (owned ? toolsFolderOf(stored, tabs, activeId, recent ?? [], catalog, allWorkspaces(s)) : legacy.context))
  const legacyHost = useStore((s) => (!owned && legacy.context ? (allWorkspaces(s).find((w) => w.id === legacy.context)?.hostId ?? null) : null))
  const legacyProject = useStore((s) => (!owned && legacy.context ? (allWorkspaces(s).find((w) => w.id === legacy.context)?.projectId ?? null) : null))
  const project: ProjectRef | null = owned ? stored : legacyHost && legacyProject ? { hostId: legacyHost, projectId: legacyProject } : null
  const set = owned ? (toolsFolder ?? (stored === null ? NO_PROJECT_SET : null)) : legacy.set
  const projectKey = JSON.stringify(project)
  const pane = useMemo<PaneValue>(
    () => ({ layoutKey, groupId, project: JSON.parse(projectKey) as ProjectRef | null, toolsFolder, set }),
    [layoutKey, groupId, projectKey, toolsFolder, set]
  )
  return { pane, shown: owned ? tabs : legacy.shown }
}

/**
 * What a project pane's tools act on (docs/specs/project-panes.md, "The tools' folder"): the folder of
 * the pane's project's thread in front, else of the one last in front, else the project's main checkout
 * on the host the pane names it by. Only threads of the pane's project move it; No project has none.
 */
function toolsFolderOf(
  project: ProjectRef | null,
  tabs: readonly WorkspaceTab[],
  activeId: string | null,
  recent: readonly string[],
  catalog: readonly CatalogProject[],
  workspaces: readonly (Workspace & { hostId: string })[]
): string | null {
  if (project === null) return null
  const byId = new Map(tabs.map((tab) => [tab.id, tab]))
  for (const id of [activeId, ...recent.slice().reverse()]) {
    const tab = id ? byId.get(id) : undefined
    if (tab?.kind === 'chat' && sameProject(projectOfThread(tab.session), project, catalog)) return placeOfThread(tab.session).folderId
  }
  const here = workspaces.filter((w) => w.hostId === project.hostId && w.projectId === project.projectId)
  return (here.find((w) => w.isPrimary) ?? here[0])?.id ?? null
}

/** The set each pane of the window shows (a workspace id or NO_PROJECT_SET), by group id, for the sidebar's open-project marks. */
const paneWorkspaces = createExternalStore<Record<string, string>>({})

/** A pane of the window says which set it shows; it forgets it when it goes. */
export function usePublishPaneWorkspace(layoutKey: string, groupId: string, set: string | null): void {
  const inWindow = tabScope(layoutKey) === WINDOW_TABS
  useEffect(() => {
    if (!inWindow) return
    paneWorkspaces.update((all) => {
      if ((all[groupId] ?? null) === set) return all
      const { [groupId]: _gone, ...rest } = all
      return set ? { ...rest, [groupId]: set } : rest
    })
  }, [inWindow, groupId, set])
  useEffect(
    () => () => {
      if (inWindow) paneWorkspaces.update(({ [groupId]: _gone, ...rest }) => rest)
    },
    [inWindow, groupId]
  )
}

/**
 * The sets the window's panes show (docs/specs/threads-under-projects.md): workspace ids and
 * NO_PROJECT_SET, as a string so a fresh map of the same ones redraws nothing, and the focused pane's.
 */
export function useOpenPaneWorkspaces(): { open: Set<string>; focused: string | null } {
  const focusedGroup = useTabLayout((s) => s.layouts[WINDOW_TABS]?.focusedGroupId ?? null)
  const key = paneWorkspaces.use((all) => Object.values(all).sort().join(' '))
  const focused = paneWorkspaces.use((all) => (focusedGroup ? (all[focusedGroup] ?? null) : null))
  return useMemo(() => ({ open: new Set(key.split(' ').filter(Boolean)), focused }), [key, focused])
}
