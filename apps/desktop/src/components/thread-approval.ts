import type { Session, ThreadItem } from '@/session-store'
import { getTranscript, useThreads, useTranscriptWith } from '@/features/threads'

type PendingPermission = Extract<ThreadItem, { kind: 'permission' }>

function isPendingPermission(item: ThreadItem): item is PendingPermission {
  return item.kind === 'permission' && item.chosen === null
}

/** The first chat working for `parentId` (a helper, a workflow's step, a chat its agent started) with an unanswered ask, if any. */
function helperAsking(sessions: Session[], parentId: string): Session | undefined {
  return sessions.find((child) => child.parentId === parentId && getTranscript(child.id).some(isPendingPermission))
}

/**
 * The unanswered ask a thread shows: its own latest, else the first of a helper working for it. A helper
 * (split_work's parts, a workflow's steps) asks here, so the person answers in the thread they talk to
 * instead of opening the helper's chat.
 */
export function usePendingApproval(session: Session): {
  ownPermission: PendingPermission | undefined
  helper: Session | undefined
  helperPermission: PendingPermission | undefined
} {
  const ownPermission = useTranscriptWith(session.id, (items) => items.findLast(isPendingPermission))
  const helper = useThreads((threads) => (ownPermission ? undefined : helperAsking(threads, session.id)))
  const helperPermission = useTranscriptWith(helper?.id ?? '', (items) => items.find(isPendingPermission))
  return { ownPermission, helper, helperPermission }
}
