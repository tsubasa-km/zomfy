import { isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { showTab } from '@/app/thread-navigation'
import type { DragPoint } from '@/lib/pointer-drag'
import { tabsOpenInNewWindow } from '@/lib/layout-key'
import type { newWindowForSidebarItem } from '@/lib/new-window-target'
import { canOpenPaneWindow, openSidebarItemInPaneWindow, openTabInPaneWindow, reopenPaneWindows, SHOW_TAB_EVENT } from '@/lib/pane-window'

// What the main window's menus and drags open in a window of their own (docs/specs/open-in-new-window.md):
// a pane window (lib/pane-window), from a tab, a thread row, a project card or a workspace's menu.

/** The main window and pane windows open pane windows (docs/specs/open-in-new-window.md). */
export const canOpenInNewWindow = (): boolean => canOpenPaneWindow()

/** Whether a tab of the layout `layoutKey` can open in a new window: not the floating panel's. */
export const canOpenTabInNewWindow = (layoutKey: string): boolean => canOpenInNewWindow() && tabsOpenInNewWindow(layoutKey)

/**
 * A tab released outside the window (or its menu's item): a pane window there, the tab in a pane of its project.
 * A floating panel's tab stays where it is.
 */
export function openTabInNewWindow(
  tab: { tabId: string; kind: string; layoutKey: string },
  screen: DragPoint | undefined,
  folderOf: (tabId: string) => string | null
): void {
  if (canOpenTabInNewWindow(tab.layoutKey)) openTabInPaneWindow(tab, screen, folderOf)
}

/** A thread row or project card released outside the window (or its menu's item). */
export function openSidebarItemInNewWindow(item: Parameters<typeof newWindowForSidebarItem>[0], screen?: DragPoint): void {
  if (canOpenInNewWindow()) openSidebarItemInPaneWindow(item, screen)
}

/** Main window: a pane window asks for a tab this window holds; the pane windows open at the last quit come back. */
export function installPaneWindows(): () => void {
  if (!isTauri()) return () => {}
  const unlistenShow = listen<string>(SHOW_TAB_EVENT, (event) => showTab(event.payload))
  reopenPaneWindows()
  return () => void unlistenShow.then((stop) => stop())
}
