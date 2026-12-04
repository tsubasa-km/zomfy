// Opening a bot's chats and home files (plan step L14b): these read the thread list and focus a thread, so they live
// in this coordinator rather than in bots-store, which may not read another store (rule R8). The
// request that makes a chat stays in bots-store (createBotChat).

import type { Bot } from '@zomfy/protocol'
import { ensureSessionLoaded } from '@/daemon-connection'
import { openEditorTab } from '@/session-store'
import { selectSession, selectWorkspace } from '@/app/thread-navigation'
import { getThread, getThreads, subscribeThreads } from '@/features/threads'
import { botChats } from '@/lib/bot-state'
import { createBotChat } from '@/stores/bots-store'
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

/** A new chat with the bot in its home, in front; with `text`, the daemon runs it as the first turn. */
export async function startBotChat(botId: string, text?: string, fromSessionId?: string): Promise<string> {
  const sessionId = await createBotChat(botId, text, fromSessionId)
  await showChatWhenKnown(sessionId)
  return sessionId
}

/** Opens the bot's newest chat, or a new one when it has none. */
export async function openBot(bot: Bot): Promise<void> {
  const newest = botChats(getThreads(), bot.id)[0]
  if (newest) {
    selectSession(newest.id)
    void ensureSessionLoaded(newest.id)
    return
  }
  await startBotChat(bot.id)
}

/** Opens a file of the bot's home (its SOUL.md, MEMORY.md) in an editor tab there, leaving Settings. */
export function openBotHomeFile(bot: Bot, path: string): void {
  closeSettings()
  selectWorkspace(bot.homeWorkspaceId)
  openEditorTab({ workspaceId: bot.homeWorkspaceId, kind: 'file', path, staged: false })
}
