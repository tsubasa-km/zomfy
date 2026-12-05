import { placeOfThread, type ThreadRecord } from '@/features/threads'
import { latestProjectThread, type ProjectOnHost } from '@/lib/project-drop'

// What a drag released outside the window opens in a window of its own: a tab, a thread row or a
// project card becomes its workspace's window, with the dragged chat in front. Pure, so the choice
// is tested without Tauri (workspace-window.ts makes the window).

export interface NewWindowTarget {
  workspaceId: string
  /** The chat to bring to the front there. */
  sessionId?: string
}

type WorkspaceRef = { id: string; hostId: string; projectId: string | null; isPrimary?: boolean }

/** A tab dragged out: its own workspace's window; a chat tab comes to the front there. */
export function newWindowForTab(
  tab: { tabId: string; kind: string },
  workspaceOf: (tabId: string) => string | null
): NewWindowTarget | null {
  const workspaceId = workspaceOf(tab.tabId)
  if (!workspaceId) return null
  return tab.kind === 'chat' ? { workspaceId, sessionId: tab.tabId } : { workspaceId }
}

/** A sidebar item dragged out: a thread row's workspace with that thread, or a project's latest thread. */
export function newWindowForSidebarItem(
  item: { kind: 'workspace' | 'project'; id: string; hostId: string; sessionId?: string; copies?: ProjectOnHost[] },
  sessions: readonly ThreadRecord[],
  workspaces: readonly WorkspaceRef[]
): NewWindowTarget | null {
  if (item.sessionId) {
    const session = sessions.find((s) => s.id === item.sessionId)
    // A side chat shows beside the chat it came from, which is what the window brings forward.
    const shown = session?.sideOf ? sessions.find((s) => s.id === session.sideOf) : session
    if (shown) return { workspaceId: placeOfThread(shown).folderId, sessionId: shown.id }
  }
  if (item.kind === 'workspace') return workspaces.some((w) => w.id === item.id) ? { workspaceId: item.id } : null
  const latest = latestProjectThread(sessions, workspaces, [{ hostId: item.hostId, projectId: item.id }, ...(item.copies ?? [])])
  if (latest) return { workspaceId: placeOfThread(latest).folderId, sessionId: latest.id }
  // A project with no thread yet: its main checkout.
  const primary = workspaces.find((w) => w.hostId === item.hostId && w.projectId === item.id && w.isPrimary)
  return primary ? { workspaceId: primary.id } : null
}
