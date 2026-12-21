import { useEffect, useMemo, useRef } from 'react'
import { allFolders, floatingFolderIdsKey, getState, useStore } from '@/session-store'
import { holdsProjectPanes, layoutKeyOf } from '@/lib/layout-key'
import {
  emptyLayout,
  groupOfTab,
  layoutFor,
  reconcileLayout,
  storeReconciledLayout,
  useTabLayout
} from '@/features/layout'
import { FLOATING_TABS, WINDOW_TABS } from '@/lib/window-role'
import { leafGroupIds, topRightGroupId } from '@/features/layout'
import { SplitLayout } from '@/components/tab-layout/SplitLayout'
import { TabGroupPane } from '@/components/tab-layout/TabGroupPane'
import { useTabKeyboard } from '@/components/tab-layout/use-tab-keyboard'
import { usePane } from '@/components/tab-layout/PaneContext'
import { syncFrontTab, tabFolderId, useTabs, type Tab } from '@/components/tab-layout/tab-model'
import { TerminalFolderDialogs } from '@/components/terminal/TerminalFolderDialogs'
import { reconcileTerminalPanes } from '@/components/terminal/terminal-pane-commands'
import { paneOwnerTab, setActivePane, useTerminalPaneState } from '@/stores/terminal-pane-store'
import { adoptsNewTabs, usePaneWindows } from '@/stores/pane-windows-store'
import { syncPaneSidebars } from '@/features/layout'
import { forgetRememberedTabs, useRememberedTabIds } from '@/features/layout'
import { adoptPaneProjects } from '@/app/pane-projects'
import '@/components/tab-layout/tab-layout.css'
import { t } from '@/i18n/i18n'

const EMPTY_TABS: Tab[] = []

// A set of tabs, as Orca draws it: a split tree of tab groups (TabGroupSplitNodeTree), each with its
// own tab strip (tab-bar/) and body. `layoutKey` names the layout: WINDOW_TABS the main window's, a pane
// window's id that window's, which hold any folder's tabs, or FLOATING_TABS the floating panel's one pane.

export function PaneArea({
  layoutKey,
  trailing,
  emptyHint,
  sidebars = true
}: {
  layoutKey: string
  /** Controls drawn at the strip's right edge (the floating panel's window buttons). */
  trailing?: React.ReactNode
  emptyHint: string
  /** Whether each pane has its own right sidebar (docs/specs/pane-sidebars.md). */
  sidebars?: boolean
}) {
  const allTabs = useTabs(layoutKey)
  const focusedId = useStore((s) => s.frontTabByKey[layoutKey])
  const panes = useTerminalPaneState()
  // Focusing a split pane's terminal (a notification, Jump to agent) focuses its tab and that pane.
  const focusTabId = useMemo(() => (focusedId ? paneOwnerTab(focusedId) : undefined), [focusedId, panes])
  const stored = useTabLayout((s) => s.layouts[layoutKeyOf(layoutKey)])
  // Tabs a project remembers are in no pane until their project brings them back, or the person opens one
  // itself: in front or placed in a pane, it shows and leaves the memory (docs/specs/project-panes.md).
  const rememberedKey = useRememberedTabIds()
  const tabs = useMemo(() => {
    if (!holdsProjectPanes(layoutKey) || !rememberedKey) return allTabs
    const remembered = new Set(rememberedKey.split(' '))
    return allTabs.filter((tab) => !remembered.has(tab.id) || tab.id === focusTabId || (stored && groupOfTab(stored, tab.id)))
  }, [allTabs, rememberedKey, layoutKey, focusTabId, stored])
  // Only the window new tabs open in sees every tab no pane holds, so only it can tell a remembered one is gone.
  const adopts = usePaneWindows((s) => adoptsNewTabs(s, layoutKey, WINDOW_TABS))
  // Gone tabs are pruned only once the owning host has listed its sessions and terminals: for the
  // window's tabs, every host it reconnects to, so a slow one does not lose its tabs' places.
  const hostListed = useStore((s) => {
    // The floating panel too holds the tabs of every host (their floating folders).
    if (holdsProjectPanes(layoutKey) || layoutKey === FLOATING_TABS) {
      const hosts = Object.values(s.hosts)
      const settled = (id: string) => s.hosts[id] !== undefined && s.hosts[id]!.connection.kind !== 'connecting'
      return hosts.some((h) => h.connection.kind === 'connected') && hosts.every((h) => settled(h.id)) && s.rememberedHosts.every(settled)
    }
    const hostId = allFolders(s).find((w) => w.id === layoutKey)?.hostId
    return hostId !== undefined && s.hosts[hostId]?.connection.kind === 'connected'
  })
  const liveIds = useMemo(() => tabs.map((t) => t.id), [tabs])
  const layout = useMemo(
    () => reconcileLayout(stored ?? emptyLayout(), liveIds, focusTabId, hostListed),
    [stored, liveIds, focusTabId, hostListed]
  )

  useEffect(() => {
    if (focusedId && focusTabId && focusedId !== focusTabId) setActivePane(focusTabId, focusedId)
  }, [focusedId, focusTabId])

  useEffect(() => {
    if (hostListed) {
      const folders = holdsProjectPanes(layoutKey) ? [null] : layoutKey === FLOATING_TABS ? floatingFolderIdsKey().split(' ').filter(Boolean) : [layoutKey]
      for (const folder of folders) reconcileTerminalPanes(folder, getState().terminals)
    }
    // Recomputed from the store, not the render's copy, so a move made since then is kept.
    storeReconciledLayout(layoutKeyOf(layoutKey), reconcileLayout(layoutFor(layoutKeyOf(layoutKey)), liveIds, focusTabId, hostListed))
    syncFrontTab(layoutKey)
  }, [layoutKey, layout, liveIds, focusTabId, hostListed])

  // A pane of the window with no project yet (a v1 layout, a new split) takes its front tab's; a tab a
  // project remembered that is gone, or is in a pane again, leaves the memory (docs/specs/project-panes.md).
  useEffect(() => {
    if (!holdsProjectPanes(layoutKey) || !hostListed) return
    const folders = new Map(allTabs.map((tab) => [tab.id, tab.kind === 'browser' ? null : tab.kind === 'start' ? tab.start.folderId : tabFolderId(tab)]))
    adoptPaneProjects((tabId) => folders.get(tabId) ?? null)
    const gone = (id: string) => (adopts && !folders.has(id)) || groupOfTab(layoutFor(layoutKeyOf(layoutKey)), id) !== null
    if (rememberedKey) forgetRememberedTabs(new Set(rememberedKey.split(' ').filter(gone)))
  }, [layoutKey, hostListed, allTabs, rememberedKey, layout, adopts])

  // Panes that went away take their sidebars' state with them; until the hosts have listed their
  // tabs the layout may still change, so it waits for them.
  useEffect(() => {
    if (sidebars && hostListed) syncPaneSidebars(layoutKeyOf(layoutKey), leafGroupIds(layout.root))
  }, [sidebars, hostListed, layoutKey, layout])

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
  const focusedPane = usePane(layoutKey, layout.focusedGroupId, focusedTabs, focusedGroup?.activeTabId ?? null).pane
  const switcher = useTabKeyboard({ layoutKey, rootRef, tabs, layout })
  const dialogsFor = holdsProjectPanes(layoutKey) || layoutKey === FLOATING_TABS ? (focusedPane.toolsFolder ?? WINDOW_TABS) : layoutKey
  const trailingGroup = topRightGroupId(layout.root)

  return (
    <div ref={rootRef} data-pane-area={layoutKey} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SplitLayout
        layoutKey={layoutKey}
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
              layoutKey={layoutKey}
              groupId={groupId}
              tabs={groupTabs}
              activeId={activeId}
              isFocused={groupId === layout.focusedGroupId}
              hasSplit={hasSplit}
              trailing={groupId === trailingGroup ? trailing : undefined}
              emptyHint={hasSplit ? t('Empty pane') : emptyHint}
              sidebar={sidebars}
            />
          )
        }}
      />
      {switcher}
      <TerminalFolderDialogs folderId={dialogsFor} />
    </div>
  )
}
