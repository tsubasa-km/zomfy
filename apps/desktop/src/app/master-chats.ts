// Opening the Master's chats and home files (plan step L14b): these read the thread list and focus a thread, so they live
// in this coordinator rather than in master-store, which may not read another store (rule R8). The
// request that makes a chat stays in master-store (createMasterChat).

import type { Master } from '@zomfy/protocol'
import { openEditorTab } from '@/session-store'
import { selectSession, selectFolder } from '@/app/thread-navigation'
import { getThread, getThreads, subscribeThreads, ensureSessionLoaded } from '@/features/threads'
import { masterChats } from '@/lib/master-threads'
import { createMasterChat } from '@/features/master'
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

/** A new chat with the Master in its home, in front; with `text`, the daemon runs it as the first turn. */
export async function startMasterChat(text?: string, fromSessionId?: string): Promise<string> {
  const sessionId = await createMasterChat(text, fromSessionId)
  await showChatWhenKnown(sessionId)
  return sessionId
}

/** Opens the Master's newest chat, or a new one when it has none. */
export async function openMaster(): Promise<void> {
  const newest = masterChats(getThreads())[0]
  if (newest) {
    selectSession(newest.id)
    void ensureSessionLoaded(newest.id)
    return
  }
  await startMasterChat()
}

/** Opens a file of the Master's home in an editor tab there, leaving Settings. */
export function openMasterHomeFile(master: Master, path: string): void {
  closeSettings()
  selectFolder(master.homeFolderId)
  openEditorTab({ folderId: master.homeFolderId, kind: 'file', path, staged: false })
}
