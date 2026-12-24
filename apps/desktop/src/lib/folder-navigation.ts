import { allFolders, floatingFolderId, getState, isFloating, setDashboardOpen } from '@/session-store'
import { shownMasterChat } from '@/app/master-page'
import { selectSession, selectFolder } from '@/app/thread-navigation'
import { getThreads } from '@/features/threads'
import { closeSettings } from '@/stores/app-overlay-store'
import { frontTab } from '@/lib/front-tab'
import { placeForNew } from '@/lib/front-tab'

// Orca's worktree navigation (Cmd+1–9, Cmd+Shift+↑/↓): numbers follow the sidebar as the user
// sees it, so grouping, sorting, pins and collapsed groups all count.

/** Workspace ids in sidebar order; falls back to creation order when the sidebar is not rendered. */
export function visibleFolderIds(): string[] {
  const seen = new Set<string>()
  for (const card of document.querySelectorAll<HTMLElement>('[data-folder-id]')) {
    const id = card.dataset.folderId
    if (id && !card.closest('[data-floating-workspace]')) seen.add(id)
  }
  if (seen.size > 0) return [...seen]
  return allFolders()
    .filter((w) => !isFloating(w.id))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((w) => w.id)
}

function show(folderId: string): void {
  selectFolder(folderId)
  if (getState().dashboardOpen) setDashboardOpen(false)
  closeSettings()
}

/** Ctrl/Cmd+1–9; returns false when there is no workspace at that position. */
export function selectFolderByIndex(index: number): boolean {
  const ids = visibleFolderIds()
  const id = ids[index]
  if (!id) return false
  show(id)
  return true
}

/** Next/previous in sidebar order, wrapping at the ends like Orca. */
export function stepFolder(delta: 1 | -1): boolean {
  const ids = visibleFolderIds()
  if (ids.length === 0) return false
  const current = ids.indexOf(frontTab().folderId ?? '')
  const next = current === -1 ? (delta === 1 ? 0 : ids.length - 1) : (current + delta + ids.length) % ids.length
  show(ids[next]!)
  return true
}

/** Cycles through agents waiting on the user, oldest tab first, starting after the one on screen. */
export function jumpToAgentNeedingYou(): boolean {
  const threads = getThreads()
  const waiting = threads.filter((s) => s.status === 'needs-you')
  if (waiting.length === 0) return false
  const front = frontTab()
  const onScreen = shownMasterChat() ?? (front.folderId ? (front.tabId ?? undefined) : undefined)
  const at = waiting.findIndex((s) => s.id === onScreen)
  selectSession(waiting[(at + 1) % waiting.length]!.id)
  closeSettings()
  return true
}

/** The workspace keyboard commands act on: the floating panel's while focus is inside it, else the main one. */
export function focusedFolderId(): string | null {
  const floating = floatingFolderId()
  if (floating && getState().floating.open && document.activeElement?.closest('[data-floating-workspace]')) return floating
  return placeForNew()
}
