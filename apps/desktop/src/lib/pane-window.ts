import { isTauri } from '@tauri-apps/api/core'
import { emitTo } from '@tauri-apps/api/event'
import { Window, getCurrentWindow } from '@tauri-apps/api/window'
import { allFolders, getState } from '@/session-store'
import { getThread, getThreads } from '@/features/threads'
import { openAppWindow, takeRememberedTabs } from '@/features/layout'
import { sameProject, type ProjectRef } from '@/features/projects'
import { getProjectCatalog } from '@/stores/project-catalog-store'
import {
  getTabLayoutState,
  groupOfTab,
  layoutFor,
  removeTabsFromLayout,
  showChat,
  storeReconciledLayout
} from '@/features/layout'
import { newWindowLayout } from '@/features/layout'
import { addPaneWindow, getPaneWindows, removePaneWindow } from '@/stores/pane-windows-store'
import { THIS_WINDOW, holdsProjectPanes, isPaneWindowKey } from '@/lib/layout-key'
import { WINDOW_ROLE, WINDOW_TABS } from '@/lib/window-role'
import { newWindowForSidebarItem, newWindowForTab, paneWindowSeed, type PaneWindowSeed } from '@/lib/new-window-target'
import type { DragPoint } from '@/lib/pointer-drag'
import { withProjectThreads } from '@/lib/project-threads-to-open'
import { heldInAnyWindow } from '@/lib/window-holds'
import { bringForward } from '@/lib/window-forward'

// Pane windows (docs/specs/open-in-new-window.md; plan leaf W4): windows other than the main one with split
// project panes, each keeping its layout in the tab layout store under its id (`pane-<uuid>`, also its window
// label). Every window shares that store through storage, so opening a window writes its first layout before
// the window starts, a closing window closes its tabs and drops its layout, and a window a tab or
// a pane is dropped on takes it out of the other window's layout as it places it (components/tab-layout/window-drop).

/** A window is asked to bring one of its tabs to the front (payload: the tab's id). */
export const SHOW_TAB_EVENT = 'pane-window:show-tab'

/** A tab or a pane's header was released over this window (payload: a WindowDrop). */
export const PANE_DROP_EVENT = 'pane-window:drop'

/** What another window dropped here: `at` in physical pixels from this window's content corner. */
export type WindowDrop =
  | { kind: 'tab'; from: string; tabId: string; at: DragPoint }
  | { kind: 'pane'; from: string; pane: PaneWindowSeed; at: DragPoint }

type Dropped = { kind: 'tab'; tabId: string } | { kind: 'pane'; pane: PaneWindowSeed }

const same = (a: ProjectRef | null, b: ProjectRef | null) => sameProject(a, b, getProjectCatalog())

const labelOf = (key: string) => (key === WINDOW_TABS ? 'main' : key)

function projectOfFolder(folderId: string): ProjectRef | null {
  const folder = allFolders().find((w) => w.id === folderId)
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
  showInWindow(labelOf(holder), tabId)
  return true
}

function showInWindow(label: string, tabId: string): void {
  void Window.getByLabel(label).then(async (window) => {
    if (!window) return
    await emitTo(label, SHOW_TAB_EVENT, tabId)
    await bringForward(window)
  })
}

/** Asks the main window to show a chat only it can (the Master's page), and brings it forward. */
export function showInMainWindow(sessionId: string): void {
  if (isTauri()) showInWindow(labelOf(WINDOW_TABS), sessionId)
}

/** The other Zomfy window (layout key) under `screen` (CSS pixels), with the point in its content's physical pixels. */
async function windowUnder(screen: DragPoint): Promise<{ key: string; at: DragPoint } | null> {
  for (const key of [WINDOW_TABS, ...getPaneWindows().windows].filter((k) => k !== THIS_WINDOW)) {
    const other = await Window.getByLabel(labelOf(key))
    if (!other || (await other.isMinimized())) continue
    const [origin, size] = await Promise.all([other.innerPosition(), other.innerSize()])
    const at = { x: screen.x * window.devicePixelRatio - origin.x, y: screen.y * window.devicePixelRatio - origin.y }
    if (at.x >= 0 && at.y >= 0 && at.x <= size.width && at.y <= size.height) return { key, at }
  }
  return null
}

/**
 * Released over another Zomfy window, `dropped` goes there (docs/specs/open-in-new-window.md, "Moving between
 * windows"): that window places it where it was released and comes forward. Whether there was one.
 */
async function dropOnWindow(dropped: Dropped, screen: DragPoint): Promise<boolean> {
  const under = await windowUnder(screen)
  if (!under) return false
  const label = labelOf(under.key)
  await emitTo(label, PANE_DROP_EVENT, { ...dropped, from: THIS_WINDOW, at: under.at } satisfies WindowDrop)
  await (await Window.getByLabel(label))?.setFocus()
  return true
}

/** Over another window, `dropped` goes there; elsewhere `seed` opens in a new window near `screen`. */
function dropOrOpen(dropped: Dropped, seed: PaneWindowSeed, screen: DragPoint | undefined): void {
  if (!screen) return openPaneWindow(seed)
  void dropOnWindow(dropped, screen).then((placed) => {
    if (!placed) openPaneWindow(seed, screen)
  })
}

/** A tab released outside the window (or its menu's `Open in New Window`): onto another window, else a new one. */
export function openTabInPaneWindow(tab: { tabId: string; kind: string }, screen: DragPoint | undefined, folderOf: (tabId: string) => string | null): void {
  const target = newWindowForTab(tab, folderOf)
  if (target) dropOrOpen({ kind: 'tab', tabId: tab.tabId }, paneWindowSeed(target, projectOfFolder, tab.tabId), screen)
}

/**
 * A thread row or project card released outside the window (or its menu's item): a window opening the
 * project, with the tabs it remembers (a project card's) and its threads no window holds, the released
 * thread, else the most recent, in front (docs/specs/project-opens-its-threads.md).
 */
export function openSidebarItemInPaneWindow(item: Parameters<typeof newWindowForSidebarItem>[0], screen?: DragPoint): void {
  const target = newWindowForSidebarItem(item, getThreads(), allFolders(getState()))
  if (!target) return
  if (target.sessionId && item.sessionId && focusWindowHolding(target.sessionId)) return
  const project = projectOfFolder(target.folderId)
  const remembered = item.kind === 'project' && !item.sessionId ? takeRememberedTabs({ hostId: item.hostId, projectId: item.id }, same) : null
  const layouts = getTabLayoutState().layouts
  const opened = withProjectThreads(remembered ?? { tabOrder: [], activeTabId: null }, project, getThreads(), same, {
    opener: item.sessionId ? target.sessionId : undefined,
    elsewhere: (id) => heldInAnyWindow(layouts, id)
  })
  openPaneWindow({ project, tabIds: opened.tabOrder, activeTabId: opened.activeTabId }, screen)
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
 * Pane window: the main window going away takes it along, keeping its layout for the next start. Closing it on
 * its own closes its tabs (components/PaneWindow).
 */
export function installPaneWindow(): () => void {
  if (!isTauri()) return () => {}
  const current = getCurrentWindow()
  const stopMain = Window.getByLabel('main').then((main) => main?.once('tauri://destroyed', () => void current.destroy()))
  return () => void stopMain.then((stop) => stop?.())
}

/** Pane window: its last tab went elsewhere, so it closes (its empty layout goes with it). */
export function closeEmptyPaneWindow(): void {
  if (isTauri()) void getCurrentWindow().close()
}

/**
 * A pane, its project and all its tabs, leaves this window: its header released over another window becomes a
 * split there; released elsewhere, or the project menu's `Open in new window`, it opens a window of its own.
 */
export function openPaneInNewWindow(groupId: string, screen?: DragPoint): void {
  const group = layoutFor(THIS_WINDOW).groups[groupId]
  if (!group) return
  const seed: PaneWindowSeed = { project: group.project ?? null, tabIds: [...group.tabOrder], activeTabId: group.activeTabId }
  dropOrOpen({ kind: 'pane', pane: seed }, seed, screen)
}

/** Whether a pane of the layout `layoutKey` can leave for a window of its own: one of this window's project panes. */
export const canPaneOpenInNewWindow = (layoutKey: string): boolean => canOpenPaneWindow() && holdsProjectPanes(layoutKey) && layoutKey === THIS_WINDOW
