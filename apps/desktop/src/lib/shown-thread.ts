import type { ThreadItem } from '@/features/threads'
import { withPendingSend, type PendingSend, type ReportedTurn } from '@/lib/pending-send'

/** Whether a transcript holds an approval nobody has answered yet. */
export function hasOpenApproval(items: readonly ThreadItem[]): boolean {
  return items.some((i) => i.kind === 'permission' && i.chosen === null)
}

/**
 * A thread as the window shows it: needs you while its transcript holds an unanswered approval
 * (before the host's own report of it arrives, and after, until the ask is answered), else working
 * while a send of this window's is pending (lib/pending-send), else as its host reported.
 */
export function shownThread<T extends ReportedTurn & { items: readonly ThreadItem[] }>(record: T, pending: PendingSend | undefined): T {
  const turn = withPendingSend(record, pending)
  return hasOpenApproval(record.items) && turn.status !== 'needs-you' ? { ...turn, status: 'needs-you' } : turn
}
