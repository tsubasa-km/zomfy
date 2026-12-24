// Bringing threads and workspaces to the front (plan step L13). Which tab a workspace shows, or where
// a picked chat opens, depends on the threads as well as on the layout, so these live in this
// coordinator, which reads both and writes the layout through session-store's layout writers;
// session-store's layout code reads no thread (docs/refactor/to-be/design.md section 5).

import {
  focusTab,
  getState,
  handOffSessionPick,
  handsOffSessionPicks,
  inWindowTabs,
  selectTab,
  setDashboardOpen
} from '@/session-store'
import { setRightSidebar } from '@/app/right-sidebar'
import { getThread, getThreads, isThreadInFolder, placeOfThread } from '@/features/threads'
import {
  activateInGroup,
  getTabLayoutState,
  groupOfTab,
  hideChats,
  keepTab,
  layoutFor,
  placeTab,
  previewTabOf,
  removeTabsFromLayout,
  setPreviewTab,
  showChat
} from '@/features/layout'
import { WINDOW_ID, WINDOW_TABS } from '@/lib/window-role'
import { layoutKeyOf } from '@/lib/layout-key'
import { focusWindowHolding } from '@/lib/pane-window'
import { closePagesBesideSidebar } from '@/lib/app-pages'
import { isMasterChat } from '@/lib/master-threads'
import { showMasterChat } from './master-page'
import { openThreadPane } from './pane-projects'
import { openStartTab } from './start-tabs'

/** The workspace a tab of the window belongs to, for the kinds of tab the window knows. */
function folderOfKnownTab(tabId: string): string | null {
  const s = getState()
  const thread = getThread(tabId)
  return (
    (thread ? placeOfThread(thread).folderId : null) ??
    s.terminals.find((x) => x.id === tabId)?.folderId ??
    s.editorTabs.find((x) => x.id === tabId)?.folderId ??
    null
  )
}

/**
 * A chat's tab in front of its workspace's, shown first if it was hidden; in the main window and a pane
 * window, in a pane of its project (docs/specs/project-panes.md, "Opening a thread from the sidebar"). A tab
 * another window holds comes to the front there (docs/specs/open-in-new-window.md). A page over the main
 * window's tabs is left for it, also when the tab was already in front under the page.
 */
function focusThreadTab(folderId: string, sessionId: string): void {
  if (focusWindowHolding(sessionId)) return
  if (WINDOW_ID !== null || inWindowTabs(folderId)) openThreadPane(sessionId)
  if (inWindowTabs(folderId)) closePagesBesideSidebar()
  showChat(sessionId)
  focusTab(folderId, sessionId)
}

/**
 * Brings a workspace to the front. In the main window that means one of its tabs: the one it last
 * had in front, else any it has open, else its latest chat; a workspace with nothing to show gets
 * the "New thread" tab, set to start the chat there.
 */
export function selectFolder(folderId: string): void {
  if (!inWindowTabs(folderId)) return
  const layout = layoutFor(WINDOW_TABS)
  const open = Object.values(layout.groups).flatMap((g) => g.tabOrder)
  const last = getState().frontTabByKey[folderId]
  const tab = last && open.includes(last) ? last : open.find((id) => folderOfKnownTab(id) === folderId)
  if (tab) {
    return selectTab(folderId, tab)
  }
  // A chat of its own first; a workspace another chat made may hold only that chat's child.
  const live = getThreads().filter((s) => isThreadInFolder(s, folderId) && !s.sideOf && !s.archived && !isMasterChat(s))
  const chat = live.findLast((s) => !s.parentId) ?? live.findLast((s) => s.origin !== 'workflow')
  if (chat) {
    return focusThreadTab(folderId, chat.id)
  }
  openStartTab({ folderId: folderId })
}

/**
 * Opens a chat picked from the sidebar's list as an editor opens a file picked from its tree: in a
 * preview tab, which the next chat picked there takes the place of. A chat that already has a tab
 * just comes to the front, and a preview tab the person works in (selectSession, a sent message, a
 * move) stays for good.
 */
export function previewSession(sessionId: string): void {
  const session = getThread(sessionId)
  if (handsOffSessionPicks() || !session || session.sideOf || isMasterChat(session) || !inWindowTabs(placeOfThread(session).folderId) || getTabLayoutState().open[sessionId]) {
    const preview = previewTabOf(WINDOW_TABS)
    selectSession(sessionId)
    // Coming back to the preview tab from the sidebar is still looking, not working in it.
    if (preview === sessionId) setPreviewTab(WINDOW_TABS, sessionId)
    return
  }
  openThreadPane(sessionId)
  const old = previewTabOf(WINDOW_TABS)
  // The preview tab is replaced only in the pane the chat opens in; one in another project's pane stays.
  const found = old ? groupOfTab(layoutFor(WINDOW_TABS), old) : null
  const slot = found && found.id === layoutFor(WINDOW_TABS).focusedGroupId ? found : null
  showChat(sessionId)
  if (old && slot) {
    placeTab(WINDOW_TABS, sessionId, slot.id, slot.tabOrder.indexOf(old))
    removeTabsFromLayout(WINDOW_TABS, [old])
    hideChats([old])
  }
  focusThreadTab(placeOfThread(session).folderId, sessionId)
  setPreviewTab(WINDOW_TABS, sessionId)
  if (getState().dashboardOpen) setDashboardOpen(false)
}

/**
 * Focuses a session wherever it lives: its workspace in the main area, the floating panel, or the Master's
 * page, where every Master chat shows (docs/specs/master/desktop.md#the-master-page). Its tab stays.
 */
export function selectSession(sessionId: string): void {
  if (handOffSessionPick(sessionId)) return
  const session = getThread(sessionId)
  if (session && isMasterChat(session)) return showMasterChat(sessionId)
  keepTab(sessionId)
  // A side chat has no tab; it shows in its workspace's drawer, beside the chat it was opened from.
  if (session?.sideOf) {
    const main = getThread(session.sideOf)
    if (main) focusThreadTab(placeOfThread(main).folderId, main.id)
    else selectFolder(placeOfThread(session).folderId)
    setRightSidebar({ open: true, tab: 'side-chat' })
  } else if (session) {
    focusThreadTab(placeOfThread(session).folderId, sessionId)
  }
  if (getState().dashboardOpen) setDashboardOpen(false)
}

/**
 * A thread picked in a pane's "+" (docs/specs/new-tab-menu-and-pins.md, "Opening a thread of the project"):
 * a tab it already has comes to the front where it is, in this window or another; else it opens as the
 * last tab of the pane `paneId` of the layout `layoutKey`.
 */
export function openThreadInPane(layoutKey: string, paneId: string, sessionId: string): void {
  if (!getThread(sessionId)) return
  const scope = layoutKeyOf(layoutKey)
  const held = groupOfTab(layoutFor(scope), sessionId)
  if (!held && focusWindowHolding(sessionId)) return
  if (!held) placeTab(scope, sessionId, paneId, Number.MAX_SAFE_INTEGER)
  activateInGroup(scope, held?.id ?? paneId, sessionId)
  selectSession(sessionId)
}

/** A tab of this window in front, as another window asked (lib/pane-window's SHOW_TAB_EVENT). */
export function showTab(tabId: string): void {
  if (getThread(tabId)) return selectSession(tabId)
  const folderId = folderOfKnownTab(tabId)
  if (folderId) focusTab(folderId, tabId)
}

// Dev-only: scripts/cdp.ts and scripts/smoke-ui.sh pick a workspace through window.__harness (daemon-connection).
if (import.meta.env.DEV) {
  const hook = (window as { __harness?: object }).__harness
  Object.assign(window, { __harness: { ...hook, selectFolder } })
}
