// The threads feature's requests to their hosts (plan step L16, decision D8): what a thread asks of its
// daemon, and the writes to the thread itself that go with it. Reactions across features (a status
// change reported, the front tab moving, terminals closing with a thread) are app/thread-actions'.

import { HARNESS_METHODS } from '@zomfy/protocol'
import { cancelSession, harnessRequest } from '@/daemon-connection'
import { settlePermission } from '@/daemon/window-requests'
import { updateTranscript } from '@/session-store'
import { EXPIRED_APPROVAL } from '@/lib/expired-approval'
import { getThread, getThreads, getTranscript } from '../model'

/** Tells the thread's host to close it; the window has already let it go. */
export function requestCloseThread(sessionId: string, hostId: string): void {
  void harnessRequest(HARNESS_METHODS.sessionClose, { sessionId }, hostId).catch(() => undefined)
}

/**
 * Answers an approval card. False when the request is not held by this window (another window ran the
 * turn). `answers` are the person's replies to an agent's questions (AskUserQuestion), keyed by question.
 */
export function answerPermission(requestId: string, optionId: string | null, answers?: Record<string, string>): boolean {
  if (settlePermission(requestId, optionId, answers)) return true
  // A card this window drew whose ask is gone (a reloaded module): nobody waits on it any more.
  for (const s of getThreads()) {
    if (!getTranscript(s.id).some((i) => i.kind === 'permission' && i.requestId === requestId && i.chosen === null)) continue
    updateTranscript(s.id, (items) => items.map((i) => (i.kind === 'permission' && i.requestId === requestId ? { ...i, chosen: EXPIRED_APPROVAL } : i)))
  }
  return false
}

/** Stops the thread's running turn; the host records it (a "Stopped" row that offers Continue). */
export function cancelTurn(sessionId: string): void {
  const session = getThread(sessionId)
  if (session) cancelSession(session.hostId, sessionId)
}
