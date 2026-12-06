import { isTauri } from '@tauri-apps/api/core'
import { emitTo } from '@tauri-apps/api/event'
import { Window, getCurrentWindow } from '@tauri-apps/api/window'
import { allWorkspaces, getState } from '@/session-store'
import { getThread, getThreads } from '@/features/threads'
import { openAppWindow, takeRememberedTabs } from '@/features/layout'
import { sameProject, type ProjectRef } from '@/features/projects'
import { getProjectCatalog } from '@/stores/project-catalog-store'
import {
  getTabLayoutState,
  groupOfTab,
  layoutFor,
  newWindowLayout,
  removeTabsFromLayout,
  returnWindowTabs,
  showChat,
  storeReconciledLayout,
  WINDOW_TABS
} from '@/stores/tab-layout-store'
import { addPaneWindow, getPaneWindows, removePaneWindow } from '@/stores/pane-windows-store'
import { THIS_WINDOW, holdsProjectPanes, isPaneWindowKey } from '@/lib/layout-key'
import { WINDOW_ROLE } from '@/lib/window-role'
import { newWindowForSidebarItem, newWindowForTab, paneWindowSeed, type PaneWindowSeed } from '@/lib/new-window-target'
import type { DragPoint } from '@/lib/pointer-drag'

// Pane windows (docs/specs/open-in-new-window.md; plan leaf W4): windows other than the main one with split
// project panes, each keeping its layout in the tab layout store under its id (`pane-<uuid>`, also its window
// label). Every window shares that store through storage, so opening a window writes its first layout before
// the window starts, and a closing window hands its tabs to the main window's layout itself.

/** A window is asked to bring one of its tabs to the front (payload: the tab's id). */
export const SHOW_TAB_EVENT = 'pane-window:show-tab'

const same = (a: ProjectRef | null, b: ProjectRef | null) => sameProject(a, b, getProjectCatalog())

const labelOf = (key: string) => (key === WINDOW_TABS ? 'main' : key)

function projectOfFolder(folderId: string): ProjectRef | null {
  const folder = allWorkspaces().find((w) => w.id === folderId)
  return folder?.projectId ? { hostId: folder.hostId, projectId: folder.projectId } : null
}

/** The main window and pane windows open pane windows; the browser preview has no windows. */
export const canOpenPaneWindow = (): boolean => isTauri() && (WINDOW_ROLE === 'main' || WINDOW_ROLE === 'pane')

function createWindow(id: string, at?: DragPoint) {
  return openAppWindow(id, {
    url: `/index.html?window=pane&id=${encodeURIComponent(id)}`,
    title: 'Zomfy',
    width: 1200,
    height: 820,
    minWidth: 560,
    minHeight: 360,
    ...(at ? { x: Math.max(0, Math.round(at.x - 120)), y: Math.max(0, Math.round(at.y - 16)) } : {})
  }, true)
}

/** Opens a pane window near `at` (screen CSS pixels) with `seed`'s pane; its tabs leave this window's panes. */
export function openPaneWindow(seed: PaneWindowSeed, at?: DragPoint): void {
  if (!canOpenPaneWindow()) return
  const id = `pane-${crypto.randomUUID()}`
  for (const tab of seed.tabIds) if (getThread(tab)) showChat(tab)
  removeTabsFromLayout(THIS_WINDOW, seed.tabIds)
  storeReconciledLayout(id, newWindowLayout(seed.project, seed.tabIds, seed.activeTabId))
  addPaneWindow(id)
  createWindow(id, at)
}

/** The window (layout key) whose panes hold `tabId`, other than this one; a pane window wins over the main one. */
function otherWindowHolding(tabId: string): string | null {
  const layouts = getTabLayoutState().layouts
  const holders = Object.keys(layouts).filter((key) => (key === WINDOW_TABS || isPaneWindowKey(key)) && groupOfTab(layouts[key]!, tabId))
  const holder = holders.find(isPaneWindowKey) ?? holders[0] ?? null
  return holder === THIS_WINDOW ? null : holder
}

/**
 * A tab lives in one window at a time: when another window holds `tabId`, that window comes forward with the
 * tab in front, and this returns true.
 */
export function focusWindowHolding(tabId: string): boolean {
  if (!isTauri()) return false
  const holder = otherWindowHolding(tabId)
  if (!holder) return false
  const label = labelOf(holder)
  void Window.getByLabel(label).then(async (window) => {
    if (!window) return
    await emitTo(label, SHOW_TAB_EVENT, tabId)
    await window.setFocus()
  })
  return true
}

/** A tab released outside every window (or its menu's `Open in New Window`). */
export function openTabInPaneWindow(tab: { tabId: string; kind: string }, screen: DragPoint | undefined, workspaceOf: (tabId: string) => string | null): void {
  const target = newWindowForTab(tab, workspaceOf)
  if (target) openPaneWindow(paneWindowSeed(target, projectOfFolder, tab.tabId), screen)
}

/** A thread row or project card released outside the window (or its menu's item). */
export function openSidebarItemInPaneWindow(item: Parameters<typeof newWindowForSidebarItem>[0], screen?: DragPoint): void {
  const target = newWindowForSidebarItem(item, getThreads(), allWorkspaces(getState()))
  if (!target) return
  if (target.sessionId && item.sessionId && focusWindowHolding(target.sessionId)) return
  const remembered = item.kind === 'project' && !item.sessionId ? takeRememberedTabs({ hostId: item.hostId, projectId: item.id }, same) : null
  openPaneWindow(paneWindowSeed(target, projectOfFolder, undefined, remembered), screen)
}

/** Main window, at start: the pane windows open when Zomfy last quit come back (docs/specs/open-in-new-window.md). */
export function reopenPaneWindows(): void {
  if (!isTauri() || WINDOW_ROLE !== 'main') return
  for (const id of getPaneWindows().windows) {
    if (!getTabLayoutState().layouts[id]) {
      removePaneWindow(id)
      continue
    }
    void Window.getByLabel(id).then((open) => {
      if (!open) createWindow(id)
    })
  }
}

/**
 * Pane window: closing it sends its tabs to the main window; the main window going away takes it along,
 * keeping its layout for the next start.
 */
export function installPaneWindow(id: string): () => void {
  if (!isTauri()) return () => {}
  const current = getCurrentWindow()
  const stopClose = current.onCloseRequested(() => {
    returnWindowTabs(id, WINDOW_TABS, same)
    removePaneWindow(id)
  })
  const stopMain = Window.getByLabel('main').then((main) => main?.once('tauri://destroyed', () => void current.destroy()))
  return () => {
    void stopClose.then((stop) => stop())
    void stopMain.then((stop) => stop?.())
  }
}

/** Pane window: its last tab went elsewhere, so it closes (its empty layout goes with it). */
export function closeEmptyPaneWindow(): void {
  if (isTauri()) void getCurrentWindow().close()
}

/** A pane's project menu `Open in new window`: the pane, its project and all its tabs, leaves for a window of its own. */
export function openPaneInNewWindow(groupId: string): void {
  const group = layoutFor(THIS_WINDOW).groups[groupId]
  if (group) openPaneWindow({ project: group.project ?? null, tabIds: [...group.tabOrder], activeTabId: group.activeTabId })
}

/** Whether a pane of the layout `layoutKey` can leave for a window of its own: one of this window's project panes. */
export const canPaneOpenInNewWindow = (layoutKey: string): boolean => canOpenPaneWindow() && holdsProjectPanes(layoutKey) && layoutKey === THIS_WINDOW
