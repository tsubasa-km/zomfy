// Moving terminals, browsers and panels between a workspace's tab strip and its pull-down drawer
// (docs/specs/drawer-tabs.md).

import { selectTab } from '@/session-store'
import { layoutKeyOf } from '@/lib/layout-key'
import { addBrowserTab } from '@/stores/browser-tab-store'
import { removeTabsFromLayout, setTabMeta } from '@/stores/tab-layout-store'
import { requestDrawer } from '@/stores/drawer-request-store'
import { drawerOrderAfterDrop } from './drawer-order'
import { closeWorkspaceTabs, selectLayoutTab, type WorkspaceTab } from './workspace-tab-model'

/** A browser tab kept in the pull-down drawer. */
export function newDrawerBrowser(workspaceId: string): string {
  const tab = addBrowserTab(workspaceId)
  setTabMeta(tab.id, { drawer: true })
  return tab.id
}

/** A drawer terminal or browser becomes a tab of the strip, in front. */
export function moveToTabStrip(workspaceId: string, tabId: string): void {
  setTabMeta(tabId, { drawer: undefined, drawerRank: undefined })
  selectTab(workspaceId, tabId)
}

/**
 * Puts a terminal or browser at `index` among a drawer's tabs, `order` being their ids as the drawer
 * shows them; one from the strip moves into the drawer, which then shows it (docs/specs/drawer-tabs.md).
 */
export function placeInDrawer(workspaceId: string, order: string[], tabId: string, index: number): void {
  drawerOrderAfterDrop(order, tabId, index).forEach((id, drawerRank) => setTabMeta(id, id === tabId ? { drawer: true, drawerRank } : { drawerRank }))
  if (!order.includes(tabId)) {
    selectLayoutTab(removeTabsFromLayout(layoutKeyOf(workspaceId), [tabId]), workspaceId)
    requestDrawer(workspaceId, tabId, 'show')
  }
}

/** A strip's panel tab dropped on a drawer: the tab closes and the drawer shows the panel. */
export function movePanelToDrawer(workspaceId: string, tab: Extract<WorkspaceTab, { kind: 'panel' }>): void {
  if (!closeWorkspaceTabs(workspaceId, [tab])) return
  requestDrawer(workspaceId, tab.panel.panel, 'show')
}

/** A strip terminal or browser goes into the pull-down drawer, which then shows it. */
export function moveToDrawer(workspaceId: string, tabId: string): void {
  setTabMeta(tabId, { drawer: true })
  requestDrawer(workspaceId, tabId, 'show')
}
