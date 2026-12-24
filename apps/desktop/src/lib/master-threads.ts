import type { Master } from '@zomfy/protocol'
import { LOCAL_HOST } from '@/daemon/hosts'
import { placeOfThread, type ThreadRecord } from '@/features/threads'

// Which threads are the Master's, and what they say about it (docs/specs/master/overview.md). Apart
// from master-state, which the master store uses: these read threads through the threads feature.

/** A chat of the Master's own, which its page shows: not a helper it started, nor a side chat. */
export function isMasterChat(thread: Pick<ThreadRecord, 'origin' | 'parentId' | 'sideOf'>): boolean {
  return thread.origin === 'master' && !thread.parentId && !thread.sideOf
}

/**
 * The Master's chats other than its one conversation, newest first: the person's earlier chats and
 * the conversations from its sources, not helpers, side chats or archived ones
 * (docs/specs/master/overview.md#one-conversation). The Master lives on this computer only.
 */
export function earlierMasterChats(sessions: readonly ThreadRecord[], conversationId: string | null): ThreadRecord[] {
  return sessions
    .filter(
      (s) => placeOfThread(s).hostId === LOCAL_HOST && isMasterChat(s) && !s.archived && s.id !== conversationId
    )
    .sort((a, b) => (b.lastActivityAt ?? b.createdAt) - (a.lastActivityAt ?? a.createdAt))
}

export type MasterActivity = 'paused' | 'waiting' | 'running' | 'idle'

/** The dot beside the Master: waiting on the person beats running; a paused Master says so. */
export function masterActivity(master: Pick<Master, 'paused'>, sessions: readonly ThreadRecord[]): MasterActivity {
  const mine = sessions.filter((s) => placeOfThread(s).hostId === LOCAL_HOST && s.origin === 'master')
  if (mine.some((s) => s.status === 'needs-you')) return 'waiting'
  if (mine.some((s) => s.status === 'working')) return 'running'
  return master.paused ? 'paused' : 'idle'
}
