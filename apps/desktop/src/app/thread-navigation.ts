// Bringing threads and workspaces to the front (plan step L13). Which tab a workspace shows, or where
// a picked chat opens, depends on the threads as well as on the layout, so these live in this
// coordinator, which reads both and writes the layout through session-store's layout writers;
// session-store's layout code reads no thread (docs/refactor/to-be/design.md section 5).

import {
  focusPoppedOutWindow,
  focusTab,
  getState,
  handOffSessionPick,
  handsOffSessionPicks,
  inWindowTabs,
  openPaneColumn,
  openStartTab,
  placePaneBeside,
  selectTab,
  setActiveWorkspace,
  setDashboardOpen,
  setRightSidebar,
} from '@/session-store'
import { getThread, getThreads, isThreadInFolder, placeOfThread } from '@/features/threads'
import {
  getTabLayoutState,
  groupOfTab,
  hideChats,
  keepTab,
  layoutFor,
  placeTab,
  previewTabOf,
  removeTabsFromLayout,
  setPreviewTab,
  showChat,
  WINDOW_TABS
} from '@/stores/tab-layout-store'
import { WINDOW_ID, WINDOW_ROLE } from '@/lib/window-role'
import { focusWindowHolding } from '@/lib/pane-window'
import { openThreadPane } from './pane-projects'
import type { PaneSide } from '@/lib/pane-tree'

/** The workspace a tab of the window belongs to, for the kinds of tab the window knows. */
function workspaceOfKnownTab(tabId: string): string | null {
  const s = getState()
  const thread = getThread(tabId)
  return (
    (thread ? placeOfThread(thread).folderId : null) ??
    s.terminals.find((x) => x.id === tabId)?.workspaceId ??
    s.editorTabs.find((x) => x.id === tabId)?.workspaceId ??
    null
  )
}

/**
 * A chat's tab in front of its workspace's, shown first if it was hidden; in the main window and a pane
 * window, in a pane of its project (docs/specs/project-panes.md, "Opening a thread from the sidebar"). A tab
 * another window holds comes to the front there (docs/specs/open-in-new-window.md).
 */
function focusThreadTab(workspaceId: string, sessionId: string): void {
  if (focusWindowHolding(sessionId)) return
  if (WINDOW_ID !== null || inWindowTabs(workspaceId)) openThreadPane(sessionId)
  showChat(sessionId)
  focusTab(workspaceId, sessionId)
}

/**
 * Brings a workspace to the front. In the main window that means one of its tabs: the one it last
 * had in front, else any it has open, else its latest chat; a workspace with nothing to show gets
 * the "New thread" tab, set to start the chat there.
 */
export function selectWorkspace(workspaceId: string): void {
  if (focusPoppedOutWindow(workspaceId)) return
  if (!inWindowTabs(workspaceId)) return setActiveWorkspace(workspaceId)
  const layout = layoutFor(WINDOW_TABS)
  const open = Object.values(layout.groups).flatMap((g) => g.tabOrder)
  const last = getState().activeSessionByWorkspace[workspaceId]
  const tab = last && open.includes(last) ? last : open.find((id) => workspaceOfKnownTab(id) === workspaceId)
  if (tab) {
    return selectTab(workspaceId, tab)
  }
  // A chat of its own first; a workspace another chat made may hold only that chat's child.
  const live = getThreads().filter((s) => isThreadInFolder(s, workspaceId) && !s.sideOf && !s.archived)
  const chat = live.findLast((s) => !s.parentId) ?? live.findLast((s) => s.origin !== 'workflow')
  if (chat) {
    return focusThreadTab(workspaceId, chat.id)
  }
  openStartTab(workspaceId)
}

/** Shows `workspaceId` in a pane of its own at the right end, or focuses its pane; the main window brings it to the front. */
export function openInColumn(workspaceId: string): void {
  if (getState().poppedOut.includes(workspaceId) || WINDOW_ROLE === 'main') return selectWorkspace(workspaceId)
  openPaneColumn(workspaceId)
}

/** Puts `workspaceId` on `side` of the pane showing `target`; the main window brings it to the front. */
export function placePane(workspaceId: string, target: string, side: PaneSide): void {
  if (getState().poppedOut.includes(workspaceId) || workspaceId === target || WINDOW_ROLE === 'main') return selectWorkspace(workspaceId)
  if (!placePaneBeside(workspaceId, target, side)) selectWorkspace(workspaceId)
}

/**
 * Opens a chat picked from the sidebar's list as an editor opens a file picked from its tree: in a
 * preview tab, which the next chat picked there takes the place of. A chat that already has a tab
 * just comes to the front, and a preview tab the person works in (selectSession, a sent message, a
 * move) stays for good.
 */
export function previewSession(sessionId: string): void {
  const session = getThread(sessionId)
  if (handsOffSessionPicks() || !session || session.sideOf || !inWindowTabs(placeOfThread(session).folderId) || getTabLayoutState().open[sessionId]) {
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

/** Focuses a session wherever it lives: its workspace in the main area, or the floating panel. Its tab stays. */
export function selectSession(sessionId: string): void {
  if (handOffSessionPick(sessionId)) return
  keepTab(sessionId)
  const session = getThread(sessionId)
  // A side chat has no tab; it shows in its workspace's drawer, beside the chat it was opened from.
  if (session?.sideOf) {
    const main = getThread(session.sideOf)
    if (main) focusThreadTab(placeOfThread(main).folderId, main.id)
    else selectWorkspace(placeOfThread(session).folderId)
    setRightSidebar({ open: true, tab: 'side-chat' })
  } else if (session) {
    focusThreadTab(placeOfThread(session).folderId, sessionId)
  }
  if (getState().dashboardOpen) setDashboardOpen(false)
}

/** A tab of this window in front, as another window asked (lib/pane-window's SHOW_TAB_EVENT). */
export function showTab(tabId: string): void {
  if (getThread(tabId)) return selectSession(tabId)
  const workspaceId = workspaceOfKnownTab(tabId)
  if (workspaceId) focusTab(workspaceId, tabId)
}

// Dev-only: scripts/cdp.ts and scripts/smoke-ui.sh pick a workspace through window.__harness (daemon-connection).
if (import.meta.env.DEV) {
  const hook = (window as { __harness?: object }).__harness
  Object.assign(window, { __harness: { ...hook, selectWorkspace } })
}
