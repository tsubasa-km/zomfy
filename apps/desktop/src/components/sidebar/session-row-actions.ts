import { layoutKeyOf } from '@/lib/layout-key'
import { getThreads, placeOfThread, type ThreadRecord } from '@/features/threads'
import { closeSession } from '@/app/thread-actions'
import { hideChats, removeTabsFromLayout } from '@/stores/tab-layout-store'
import { chatSelection } from '@/stores/list-selection'
import { frontTab } from '@/lib/front-tab'
import { t } from '@/i18n/i18n'

// What a chat row's gestures and menu do (SessionRow.tsx): the rows a Shift range covers, the chat open in
// front, closing chats' tabs, deleting chats.

/** Chat rows as the sidebar draws them, for Shift ranges; a chat listed twice counts once. */
export function renderedChats(row: Element): string[] {
  const root = row.closest('aside, nav') ?? document
  return [...new Set([...root.querySelectorAll<HTMLElement>('[data-session-id]')].map((el) => el.dataset.sessionId!))]
}

/** The chat open in front, which joins the first Ctrl-click's selection. */
export function openChatId(): string | null {
  const { folderId, tabId } = frontTab()
  return folderId ? tabId : null
}

/** Takes the chats' tabs away; the chats stay in the sidebar, as a tab's close does. */
export function closeChatTabs(ids: string[]): void {
  const sessions = getThreads().filter((s) => ids.includes(s.id))
  for (const folderId of new Set(sessions.map((s) => placeOfThread(s).folderId))) {
    removeTabsFromLayout(layoutKeyOf(folderId), sessions.filter((s) => placeOfThread(s).folderId === folderId).map((s) => s.id))
  }
  hideChats(ids)
}

export function deleteChats(sessions: ThreadRecord[]): void {
  const question =
    sessions.length === 1
      ? t('Delete "{title}"? Their conversations are removed for good.', { title: sessions[0]!.title })
      : t('Delete {n} threads? Their conversations are removed for good.', { n: sessions.length })
  if (!window.confirm(question)) return
  chatSelection.reset()
  for (const s of sessions) void closeSession(s.id)
}
