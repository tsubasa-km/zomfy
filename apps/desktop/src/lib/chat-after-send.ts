import { toast } from 'sonner'
import { inWindowTabs } from '@/session-store'
import { openStartTab } from '@/app/start-tabs'
import { selectSession } from '@/app/thread-navigation'
import { getThread, placeOfThread } from '@/features/threads'
import { closeWorkspaceTabs } from '@/components/tab-layout/workspace-tab-model'
import { t } from '@/i18n/i18n'

// "Send, then a new thread" (docs/specs/send-and-new-thread.md): a send made with Shift leaves its
// thread running in the background and the main view goes to New thread, ready for the next task.
// Threads keep their place in the sidebar, and the toast opens the one just sent to.

/** Whether a thread in this workspace can be left for New thread after a send. */
export function canLeaveForNewThread(workspaceId: string, sideChat: boolean): boolean {
  // Only the main window's tabs, in any of its panes: side chats, the floating panel and
  // popped-out workspaces stay. Every pane's button shows it while Shift is held, not only the focused one's.
  return !sideChat && inWindowTabs(workspaceId)
}

/** Offers the thread just sent to, for a sender who wants to watch it after all. */
export function announceSent(sessionId: string): void {
  toast(t('Message sent. The thread keeps running in the sidebar.'), {
    action: { label: t('Open'), onClick: () => selectSession(sessionId) }
  })
}

/** Closes the thread's tab (the thread keeps running) and shows New thread. */
export function leaveChatForNewChat(sessionId: string): void {
  const session = getThread(sessionId)
  if (!session) return
  closeWorkspaceTabs(placeOfThread(session).folderId, [{ kind: 'chat', id: session.id, createdAt: session.createdAt, session }])
  openStartTab()
  announceSent(sessionId)
}
