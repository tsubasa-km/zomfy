import { overlayThread, requestMarkSeen, type ThreadRecord } from '@/features/threads'

/**
 * Tells the chat's host the person was shown it since its turn was handed back, so it can go Quiet
 * once left alone (docs/specs/turn-taking-states.md). Shown at once; an older host ignores it.
 */
export function noteChatSeen(session: Pick<ThreadRecord, 'id' | 'yourTurnSince' | 'seenAt'>): void {
  const since = session.yourTurnSince
  if (since == null || (session.seenAt != null && session.seenAt >= since)) return
  overlayThread(session.id, { seenAt: Date.now() })
  void requestMarkSeen(session.id).catch(() => undefined)
}
