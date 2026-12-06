import type { Bot } from '@zomfy/protocol'
import { LOCAL_HOST } from '@/daemon/hosts'
import { placeOfThread, type ThreadRecord } from '@/features/threads'

// Which threads are a bot's, and what they say about it (docs/specs/bots/desktop.md). Apart from
// bot-state, which the bots store uses: these read threads through the threads feature.

/** A bot's chats, newest first (bot chats on this computer only). */
export function botChats(sessions: readonly ThreadRecord[], botId: string): ThreadRecord[] {
  return sessions
    .filter((s) => placeOfThread(s).hostId === LOCAL_HOST && s.origin === 'bot' && s.botId === botId && !s.parentId && !s.archived)
    .sort((a, b) => (b.lastActivityAt ?? b.createdAt) - (a.lastActivityAt ?? a.createdAt))
}

export type BotActivity = 'paused' | 'waiting' | 'running' | 'idle'

/** The dot beside a bot: waiting on the person beats running; a paused bot says so. */
export function botActivity(bot: Bot, sessions: readonly ThreadRecord[]): BotActivity {
  const mine = sessions.filter((s) => placeOfThread(s).hostId === LOCAL_HOST && s.origin === 'bot' && s.botId === bot.id)
  if (mine.some((s) => s.status === 'needs-you')) return 'waiting'
  if (mine.some((s) => s.status === 'working')) return 'running'
  return bot.paused ? 'paused' : 'idle'
}
