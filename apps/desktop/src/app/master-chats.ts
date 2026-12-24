// Opening the Master's conversation and home files (plan step L14b): these read the thread list and focus a thread, so
// they live in this coordinator rather than in master-store, which may not read another store (rule R8). The
// request for the conversation stays in master-store (masterConversation).

import type { Master } from '@zomfy/protocol'
import { openEditorTab } from '@/session-store'
import { openProjectPane } from '@/app/pane-projects'
import { selectSession } from '@/app/thread-navigation'
import { getThread, subscribeThreads, ensureSessionLoaded } from '@/features/threads'
import { getMaster, masterConversation } from '@/features/master'
import { closeSettings } from '@/stores/app-overlay-store'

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
 * on the Master's page; the daemon makes it the first time. With `text`, the daemon queues it as a turn
 * there. A conversation this window knows shows at once, and the daemon is still asked, as it may have a
 * move of it to finish.
 */
export async function openMaster(text?: string, fromSessionId?: string): Promise<string> {
  const known = text === undefined ? (getMaster().master?.conversationId ?? null) : null
  const shown = known !== null && getThread(known) !== undefined
  if (shown) selectSession(known)
  const sessionId = await masterConversation(text, fromSessionId)
  // Shown already, it is not shown again: the person may have closed the page meanwhile.
  if (!shown || sessionId !== known) await showChatWhenKnown(sessionId)
  return sessionId
}

/** Opens a file of the Master's home in an editor tab there, leaving Settings. */
export function openMasterHomeFile(master: Master, path: string): void {
  closeSettings()
  // The home is in no project, so its files open in a pane of none.
  openProjectPane(null)
  openEditorTab({ folderId: master.homeFolderId, kind: 'file', path, staged: false })
}
