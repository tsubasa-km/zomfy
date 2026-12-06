import { useEffect, useMemo, useRef } from 'react'
import { allWorkspaces, getState, useStore } from '@/session-store'
import { holdsProjectPanes, layoutKeyOf } from '@/lib/layout-key'
import {
  emptyLayout,
  layoutFor,
  reconcileLayout,
  storeReconciledLayout,
  useTabLayout
} from '@/stores/tab-layout-store'
import { WINDOW_TABS } from '@/lib/window-role'
import { leafGroupIds, topRightGroupId } from '@/stores/layout-tree'
import { SplitLayout } from '@/components/tab-layout/SplitLayout'
import { TabGroupPane } from '@/components/tab-layout/TabGroupPane'
import { useTabKeyboard } from '@/components/tab-layout/use-tab-keyboard'
import { usePane } from '@/components/tab-layout/PaneContext'
import { syncWorkspaceFocus, tabWorkspaceId, useWorkspaceTabs, type WorkspaceTab } from '@/components/tab-layout/workspace-tab-model'
import { TerminalWorkspaceDialogs } from '@/components/terminal/TerminalWorkspaceDialogs'
import { reconcileWorkspacePanes } from '@/components/terminal/terminal-pane-commands'
import { paneOwnerTab, setActivePane, useTerminalPaneState } from '@/stores/terminal-pane-store'
import { syncPaneSidebars } from '@/stores/pane-sidebar-store'
import { forgetRememberedTabs, useRememberedTabIds } from '@/features/layout'
import { adoptPaneProjects } from '@/app/pane-projects'
import '@/components/tab-layout/tab-layout.css'
import { t } from '@/i18n/i18n'

const EMPTY_TABS: WorkspaceTab[] = []

// A set of tabs, as Orca draws it: a split tree of tab groups (TabGroupSplitNodeTree), each with its
// own tab strip (tab-bar/) and body. `workspaceId` names one workspace's tabs (the floating panel, a
// pop-out window the old way), with WINDOW_TABS the main window's or with a pane window's id that window's,
// which hold any workspace's.

export function WorkspaceTabs({
  workspaceId,
  trailing,
  emptyHint,
  sidebars = true
}: {
  workspaceId: string
  /** Controls drawn at the strip's right edge (the floating panel's window buttons). */
  trailing?: React.ReactNode
  emptyHint: string
  /** Whether each pane has its own right sidebar (docs/specs/pane-sidebars.md). */
  sidebars?: boolean
}) {
  const allTabs = useWorkspaceTabs(workspaceId)
  // Tabs a project remembers are in no pane until their project brings them back (docs/specs/project-panes.md).
  const rememberedKey = useRememberedTabIds()
  const tabs = useMemo(() => {
    if (!holdsProjectPanes(workspaceId) || !rememberedKey) return allTabs
    const remembered = new Set(rememberedKey.split(' '))
    return allTabs.filter((tab) => !remembered.has(tab.id))
  }, [allTabs, rememberedKey, workspaceId])
  const focusedId = useStore((s) => s.activeSessionByWorkspace[workspaceId])
  const panes = useTerminalPaneState()
  // Focusing a split pane's terminal (a notification, Jump to agent) focuses its tab and that pane.
  const focusTabId = useMemo(() => (focusedId ? paneOwnerTab(focusedId) : undefined), [focusedId, panes])
  // Gone tabs are pruned only once the owning host has listed its sessions and terminals: for the
  // window's tabs, every host it reconnects to, so a slow one does not lose its tabs' places.
  const hostListed = useStore((s) => {
    if (holdsProjectPanes(workspaceId)) {
      const hosts = Object.values(s.hosts)
      const settled = (id: string) => s.hosts[id] !== undefined && s.hosts[id]!.connection.kind !== 'connecting'
      return hosts.some((h) => h.connection.kind === 'connected') && hosts.every((h) => settled(h.id)) && s.rememberedHosts.every(settled)
    }
    const hostId = allWorkspaces(s).find((w) => w.id === workspaceId)?.hostId
    return hostId !== undefined && s.hosts[hostId]?.connection.kind === 'connected'
  })
  const stored = useTabLayout((s) => s.layouts[layoutKeyOf(workspaceId)])
  const liveIds = useMemo(() => tabs.map((t) => t.id), [tabs])
  const layout = useMemo(
    () => reconcileLayout(stored ?? emptyLayout(), liveIds, focusTabId, hostListed),
    [stored, liveIds, focusTabId, hostListed]
  )

  useEffect(() => {
    if (focusedId && focusTabId && focusedId !== focusTabId) setActivePane(focusTabId, focusedId)
  }, [focusedId, focusTabId])

  useEffect(() => {
    if (hostListed) reconcileWorkspacePanes(holdsProjectPanes(workspaceId) ? null : workspaceId, getState().terminals)
    // Recomputed from the store, not the render's copy, so a move made since then is kept.
    storeReconciledLayout(layoutKeyOf(workspaceId), reconcileLayout(layoutFor(layoutKeyOf(workspaceId)), liveIds, focusTabId, hostListed))
    syncWorkspaceFocus(workspaceId)
  }, [workspaceId, layout, liveIds, focusTabId, hostListed])

  // A pane of the window with no project yet (a v1 layout, a new split) takes its front tab's; a tab a
  // project remembered that is gone leaves the memory (docs/specs/project-panes.md).
  useEffect(() => {
    if (!holdsProjectPanes(workspaceId) || !hostListed) return
    const folders = new Map(allTabs.map((tab) => [tab.id, tab.kind === 'browser' ? null : tab.kind === 'start' ? tab.start.workspaceId : tabWorkspaceId(tab)]))
    adoptPaneProjects((tabId) => folders.get(tabId) ?? null)
    if (rememberedKey) forgetRememberedTabs(new Set(rememberedKey.split(' ').filter((id) => !folders.has(id))))
  }, [workspaceId, hostListed, allTabs, rememberedKey, layout])

  // Panes that went away take their sidebars' state with them; until the hosts have listed their
  // tabs the layout may still change, so it waits for them.
  useEffect(() => {
    if (sidebars && hostListed) syncPaneSidebars(layoutKeyOf(workspaceId), leafGroupIds(layout.root))
  }, [sidebars, hostListed, workspaceId, layout])

  const rootRef = useRef<HTMLDivElement>(null)
  const byId = useMemo(() => new Map(tabs.map((t) => [t.id, t])), [tabs])
  // Each group's tabs, kept while neither the layout nor any tab changed, so its (memoised) pane does not redraw.
  const tabsByGroup = useMemo(
    () => new Map(Object.values(layout.groups).map((g) => [g.id, g.tabOrder.flatMap((id) => byId.get(id) ?? [])])),
    [layout, byId]
  )
  const hasSplit = leafGroupIds(layout.root).length > 1
  // The terminal menus' dialogs belong to the focused pane's tools' folder, whose "+" or pin asked for
  // them (docs/specs/project-panes.md).
  const focusedGroup = layout.groups[layout.focusedGroupId]
  const focusedTabs = tabsByGroup.get(layout.focusedGroupId) ?? EMPTY_TABS
  const focusedPane = usePane(workspaceId, layout.focusedGroupId, focusedTabs, focusedGroup?.activeTabId ?? null).pane
  const switcher = useTabKeyboard({ workspaceId, rootRef, tabs, layout })
  const dialogsFor = holdsProjectPanes(workspaceId) ? (focusedPane.toolsFolder ?? WINDOW_TABS) : workspaceId
  const trailingGroup = topRightGroupId(layout.root)

  return (
    <div ref={rootRef} data-workspace-tabs={workspaceId} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SplitLayout
        workspaceId={workspaceId}
        node={layout.root}
        renderLeaf={(groupId) => {
          const group = layout.groups[groupId]
          if (!group) return null
          const groupTabs = tabsByGroup.get(groupId) ?? []
          const activeId =
            groupTabs.find((t) => t.id === group.activeTabId)?.id ??
            [...group.recentTabIds].reverse().find((id) => byId.has(id) && group.tabOrder.includes(id)) ??
            groupTabs[0]?.id ??
            null
          return (
            <TabGroupPane
              key={groupId}
              workspaceId={workspaceId}
              groupId={groupId}
              tabs={groupTabs}
              activeId={activeId}
              isFocused={groupId === layout.focusedGroupId}
              hasSplit={hasSplit}
              trailing={groupId === trailingGroup ? trailing : undefined}
              emptyHint={hasSplit ? t('Empty workspace') : emptyHint}
              sidebar={sidebars}
            />
          )
        }}
      />
      {switcher}
      <TerminalWorkspaceDialogs workspaceId={dialogsFor} />
    </div>
  )
}
