// Values derived from a thread list or a transcript alone, with no store behind them.

import type { SessionStatus, TurnEndMeta } from '@zomfy/protocol'
import type { ThreadItem, ThreadRecord } from './types'

/** Highest-priority status across a workspace's sessions, ordered like Orca's card overlay. */
export function workspaceStatus(sessions: readonly Pick<ThreadRecord, 'status'>[]): SessionStatus | 'none' {
  if (sessions.some((s) => s.status === 'needs-you')) return 'needs-you'
  if (sessions.some((s) => s.status === 'working')) return 'working'
  if (sessions.some((s) => s.status === 'error')) return 'error'
  return sessions.length > 0 ? 'idle' : 'none'
}

/**
 * How the chat's latest turn ended short, if it did and nothing came after: the newest item that
 * is not a status line ("Worked for 3s", warnings) is a notice carrying a turn end.
 */
export function latestTurnEnd(items: readonly ThreadItem[]): TurnEndMeta | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (item.kind === 'compaction') continue
    if (item.kind !== 'notice') return null
    if (item.turnEnd) return item.turnEnd
    if (item.severity === 'error') return null
  }
  return null
}
