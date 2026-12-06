// The right sidebar is each split pane's own (docs/specs/pane-sidebars.md): what shows or hides the focused
// pane's, given a tab of the sidebar (plan leaf P1a, moved out of session-store so it imports no layout store).

import { setRightSidebarState, type RightSidebarTab, type StoreState } from '@/session-store'
import { WINDOW_ID } from '@/lib/window-role'
import { layoutFor, WINDOW_TABS } from '@/stores/tab-layout-store'
import { hidePaneSidebar, paneSidebarKey, showPaneSidebar, togglePaneSidebar } from '@/stores/pane-sidebar-store'

/** The panel id (components/tab-layout/workspace-panels.tsx) of what a right sidebar tab showed. */
function panelOf(tab: RightSidebarTab): string {
  return tab.startsWith('plugin:') ? `plugin:${tab}` : `panel:${tab}`
}

/** The sidebar of the pane being worked in, in this window's panes: the main window's, or a pane window's. */
export function focusedPaneSidebarKey(): string {
  const scope = WINDOW_ID ?? WINDOW_TABS
  return paneSidebarKey(scope, layoutFor(scope).focusedGroupId)
}

/** Shows (with `tab`) or hides the focused pane's sidebar. */
export function setRightSidebar(change: Partial<StoreState['rightSidebar']>): void {
  setRightSidebarState(change)
  const key = focusedPaneSidebarKey()
  if (change.open === false) hidePaneSidebar(key)
  else showPaneSidebar(key, change.tab ? panelOf(change.tab) : undefined)
}

/** The focused pane's sidebar on `tab`, or closed when it already shows that (or, without `tab`, anything). */
export function toggleActivePaneSidebar(tab?: RightSidebarTab): void {
  togglePaneSidebar(focusedPaneSidebarKey(), tab ? panelOf(tab) : undefined)
}
