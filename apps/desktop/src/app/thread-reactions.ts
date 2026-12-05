// What the window does when a host's thread list changes (plan step L12): status transitions for
// notifications and the follow-up queue, unread marks, the "Worked for Ns" line, the front tab
// following a moved or closed chat, and carrying open chats into the window's tabs. features/threads
// stores the list (L18); this coordinator reads the threads and the layout around each change and writes
// the reactions, so no store has to import another (rule R8, docs/refactor/to-be/design.md section 5).

import type { SessionInfo, SessionStatus } from '@zomfy/protocol'
import {
  batchUpdates,
  floatingWorkspaceId,
  followMovedChat,
  getState,
  markUnread,
  setFrontTab,
  wasShownBefore
} from '@/session-store'
import type { HostId } from '@/daemon/hosts'
import {
  applyThreadList,
  endSend,
  getThread,
  getThreads,
  isThreadInFolder,
  isTranscriptLoaded,
  placeOfThread,
  removeThreads,
  threadOfInfo,
  updateTranscript,
  type ThreadRecord
} from '@/features/threads'
import { carriesOverOpenChats, carryOverOpenChats } from '@/stores/tab-layout-store'
import { getSetting } from '@/stores/settings-store'
import { marksUnread } from '@/lib/child-threads'
import { t } from '@/i18n/i18n'

export type SessionTransition = { session: ThreadRecord; from: SessionStatus; to: SessionStatus }
const transitionListeners = new Set<(t: SessionTransition) => void>()

/** Status changes the host reports, for notifications; fired after the store updates. */
export function onSessionTransition(listener: (t: SessionTransition) => void): () => void {
  transitionListeners.add(listener)
  return () => transitionListeners.delete(listener)
}

function report(transitions: SessionTransition[]): void {
  for (const transition of transitions) for (const listener of transitionListeners) listener(transition)
}

/** Applies one host's session list and what the window does about what changed in it. */
export function applySessionList(hostId: HostId, list: SessionInfo[]): void {
  if (carriesOverOpenChats()) {
    const floating = floatingWorkspaceId()
    const carried = (thread: ThreadRecord | null) =>
      thread && !thread.sideOf && !thread.archived && (wasShownBefore(placeOfThread(thread).folderId) || placeOfThread(thread).folderId === floating)
    carryOverOpenChats(list.flatMap((info) => (carried(threadOfInfo(hostId, info)) ? [info.id] : [])))
  }
  const before = new Map(getThreads().map((s) => [s.id, s]))
  const transitions: SessionTransition[] = []
  batchUpdates(() => {
    const restored = applyThreadList(hostId, list)
    for (const info of list) {
      // A session the window does not list (an outside client's) has no thread to compare.
      const session = getThread(info.id)
      const old = !session || restored.has(info.id) ? undefined : before.get(info.id)
      if (!session || !old) continue
      // The turn just ended: draw Orca's settled status line under it.
      if (isTranscriptLoaded(info.id) && old.turnStartedAt !== null && getThread(info.id)?.turnStartedAt === null) {
        const seconds = Math.max(1, Math.round((Date.now() - old.turnStartedAt) / 1000))
        updateTranscript(info.id, (items) => [...items, { kind: 'notice', text: t('Worked for {seconds}s', { seconds }) }])
      }
      // A chat that moved to another workspace (its agent's move_chat) takes the view along when it was in front.
      const [from, to] = [placeOfThread(old).folderId, placeOfThread(session).folderId]
      if (from !== to) followMovedChat(info.id, from, to)
      if (old.status === session.status) continue
      transitions.push({ session, from: old.status, to: session.status })
      // Orca marks a workspace unread when its agent finishes or asks, until the user looks. A
      // thread another thread started reports to that one instead (lib/child-threads).
      const ended = session.status === 'needs-you' || (old.status === 'working' && session.status !== 'working')
      if (ended && marksUnread(session, getSetting('notifyHelperThreads'))) markUnread(info.id)
    }
  })
  report(transitions)
}

/** Drops a chat; when it was its workspace's front tab, the workspace's latest other chat takes the front. */
export function removeThread(sessionId: string): void {
  const session = getThread(sessionId)
  if (!session) return
  batchUpdates(() => {
    const { folderId } = placeOfThread(session)
    const wasFront = getState().activeSessionByWorkspace[folderId] === sessionId
    removeThreads(new Set([sessionId]))
    if (wasFront) setFrontTab(folderId, getThreads().findLast((s) => isThreadInFolder(s, folderId))?.id ?? null)
  })
}

/** endSend, reporting the status change when what the host said while the request was in flight takes effect. */
export function finishSend(id: string, token: symbol, outcome: 'not-sent' | 'replied' | 'failed'): void {
  const before = getThread(id)
  endSend(id, token, outcome)
  const after = getThread(id)
  if (outcome === 'not-sent' || !before || !after || before.status === after.status) return
  report([{ session: after, from: before.status, to: after.status }])
}
