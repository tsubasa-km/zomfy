// Opening the Master's conversation and home files (plan step L14b): these read the thread list and focus a thread, so
// they live in this coordinator rather than in master-store, which may not read another store (rule R8). The
// request for the conversation stays in master-store (masterConversation).

import type { Master } from '@zomfy/protocol'
import { openEditorTab } from '@/session-store'
import { selectSession, selectFolder } from '@/app/thread-navigation'
import { getThread, subscribeThreads, ensureSessionLoaded } from '@/features/threads'
import { masterConversation } from '@/features/master'
import { closeSettings } from '@/stores/app-overlay-store'
import { requestComposerFocus } from '@/chat-actions'

/** Brings a chat the daemon just made to the front once this window has heard of it. */
export function showChatWhenKnown(sessionId: string, timeoutMs = 10_000): Promise<boolean> {
  const known = () => getThread(sessionId) !== undefined
  const show = () => {
    selectSession(sessionId)
    void ensureSessionLoaded(sessionId)
  }
  if (known()) {
    show()
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    const stop = subscribeThreads(() => {
      if (!known()) return
      stop()
      clearTimeout(timer)
      show()
      resolve(true)
    })
    const timer = setTimeout(() => {
      stop()
      resolve(false)
    }, timeoutMs)
  })
}

/**
 * Opens the person's one conversation with the Master (docs/specs/master/overview.md#one-conversation),
 * which the daemon makes the first time; with `text`, the daemon queues it as a turn there.
 */
export async function openMaster(text?: string, fromSessionId?: string): Promise<string> {
  const sessionId = await masterConversation(text, fromSessionId)
  // The composer is ready to type in as the conversation shows.
  requestComposerFocus(sessionId)
  await showChatWhenKnown(sessionId)
  return sessionId
}

/** Opens a file of the Master's home in an editor tab there, leaving Settings. */
export function openMasterHomeFile(master: Master, path: string): void {
  closeSettings()
  selectFolder(master.homeFolderId)
  openEditorTab({ folderId: master.homeFolderId, kind: 'file', path, staged: false })
}
