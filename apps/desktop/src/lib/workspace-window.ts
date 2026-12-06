import { isTauri } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { Window, getCurrentWindow } from '@tauri-apps/api/window'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { allProjects, findWorkspace, getState, onPoppedOutSelect, setPoppedOut } from '@/session-store'
import { openInColumn, selectWorkspace, showTab } from '@/app/thread-navigation'
import { dropPaneAt } from '@/components/pane-drop'
import type { DragPoint } from '@/lib/pointer-drag'
import { t } from '@/i18n/i18n'
import { projectLabel } from '@/components/sidebar/workspace-visibility'
import type { newWindowForSidebarItem } from '@/lib/new-window-target'
import { canOpenPaneWindow, openSidebarItemInPaneWindow, openTabInPaneWindow, reopenPaneWindows, SHOW_TAB_EVENT } from '@/lib/pane-window'
import { openAppWindow } from '@/features/layout'

// A workspace popped out into a window of its own (`?window=workspace&workspace=<id>`), so two
// projects can sit on separate monitors. The main window keeps the workspace out of its own view
// while that window is open, and selecting it there brings the window forward. A pane header dragged
// out of the main window opens one where it was dropped; one dragged from a workspace window onto the
// main window goes back there, into the pane it was dropped on.

const RETURN_EVENT = 'workspace-window:return'
/** A workspace window already open is asked to bring this chat to the front. */
export const SHOW_EVENT = 'workspace-window:show-session'

/** A workspace coming back; `at` is where it was dropped, in physical pixels from the main window's content corner. */
type ReturnPayload = { workspaceId: string; at?: DragPoint }

export const canPopOutWorkspace = (): boolean => isTauri()

const labelFor = (workspaceId: string) => `workspace-${workspaceId.replace(/[^a-zA-Z0-9_-]/g, '-')}`

export function workspaceWindowTitle(workspaceId: string): string {
  const workspace = findWorkspace(workspaceId)
  const project = allProjects().find((p) => p.id === workspace?.projectId)
  const name = workspace?.displayName ?? workspace?.name ?? t('Workspace')
  return `${project ? `${projectLabel(project)} · ` : ''}${name} — Zomfy`
}

/**
 * `at` (screen CSS pixels) puts the new window's top left near where the pane was dropped;
 * `sessionId` is the chat to show in front there.
 */
export async function popOutWorkspace(workspaceId: string, at?: DragPoint, sessionId?: string): Promise<void> {
  const label = labelFor(workspaceId)
  const existing = await WebviewWindow.getByLabel(label)
  if (existing) {
    if (sessionId) await emitTo(label, SHOW_EVENT, sessionId)
    await existing.setFocus()
    return
  }
  const session = sessionId ? `&session=${encodeURIComponent(sessionId)}` : ''
  const window = openAppWindow(label, {
    url: `/index.html?window=workspace&workspace=${encodeURIComponent(workspaceId)}${session}`,
    title: workspaceWindowTitle(workspaceId),
    width: 1200,
    height: 820,
    minWidth: 560,
    minHeight: 360,
    ...(at ? { x: Math.max(0, Math.round(at.x - 120)), y: Math.max(0, Math.round(at.y - 16)) } : {})
  }, true)
  setPoppedOut(workspaceId, true)
  void window.once('tauri://error', () => setPoppedOut(workspaceId, false))
  void window.once('tauri://destroyed', () => setPoppedOut(workspaceId, false))
}

/** The main window and pane windows open pane windows (docs/specs/open-in-new-window.md). */
export const canOpenInNewWindow = (): boolean => canOpenPaneWindow()

/** A tab released outside the window (or its menu's item): a pane window there, the tab in a pane of its project. */
export function openTabInNewWindow(
  tab: { tabId: string; kind: string },
  screen: DragPoint | undefined,
  workspaceOf: (tabId: string) => string | null
): void {
  if (canOpenInNewWindow()) openTabInPaneWindow(tab, screen, workspaceOf)
}

/** A thread row or project card released outside the window (or its menu's item). */
export function openSidebarItemInNewWindow(item: Parameters<typeof newWindowForSidebarItem>[0], screen?: DragPoint): void {
  if (canOpenInNewWindow()) openSidebarItemInPaneWindow(item, screen)
}

/** Main window: selecting a popped-out workspace focuses its window; "back" returns it here. */
export function installWorkspaceWindows(): () => void {
  if (!isTauri()) return () => {}
  onPoppedOutSelect((workspaceId) => {
    void WebviewWindow.getByLabel(labelFor(workspaceId)).then((window) => {
      if (window) return window.setFocus()
      // The window went away without telling us; show the workspace here again.
      setPoppedOut(workspaceId, false)
      selectWorkspace(workspaceId)
    })
  })
  // A pane window asks for a tab this window holds; the pane windows open at the last quit come back.
  const unlistenShow = listen<string>(SHOW_TAB_EVENT, (event) => showTab(event.payload))
  reopenPaneWindows()
  const unlisten = listen<string | ReturnPayload>(RETURN_EVENT, (event) => {
    // An older window sends the bare id.
    const { workspaceId, at } = typeof event.payload === 'string' ? { workspaceId: event.payload, at: undefined } : event.payload
    setPoppedOut(workspaceId, false)
    const point = at && { x: at.x / window.devicePixelRatio, y: at.y / window.devicePixelRatio }
    // Dropped on a pane: there. Otherwise back beside the others when panes are showing.
    if (point && dropPaneAt(workspaceId, point)) {
      // Placed.
    } else if (getState().columns.length > 1) openInColumn(workspaceId)
    else selectWorkspace(workspaceId)
    // The user asked for the workspace back here, so bringing this window forward is intended.
    void getCurrentWindow().setFocus()
  })
  return () => {
    void unlisten.then((stop) => stop())
    void unlistenShow.then((stop) => stop())
  }
}

/** Workspace window: hands its workspace back to the main window and closes. */
export async function returnToMainWindow(workspaceId: string, at?: DragPoint): Promise<void> {
  const payload: ReturnPayload = at ? { workspaceId, at } : { workspaceId }
  await emitTo('main', RETURN_EVENT, payload)
  await getCurrentWindow().close()
}

/**
 * Workspace window: its header was dropped outside it. Over the main window, the workspace goes
 * back there, into the pane under the pointer; elsewhere nothing happens (the window itself moves
 * by its title bar).
 */
export async function returnByDrop(workspaceId: string, screen: DragPoint): Promise<void> {
  const main = await Window.getByLabel('main')
  if (!main) return
  const [origin, size] = await Promise.all([main.innerPosition(), main.innerSize()])
  const x = screen.x * window.devicePixelRatio - origin.x
  const y = screen.y * window.devicePixelRatio - origin.y
  if (x < 0 || y < 0 || x > size.width || y > size.height) return
  await returnToMainWindow(workspaceId, { x, y })
}
