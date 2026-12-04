// Values derived from a thread list alone, with no store behind them.

import type { SessionStatus } from '@zomfy/protocol'
import type { ThreadRecord } from './types'

/** Highest-priority status across a workspace's sessions, ordered like Orca's card overlay. */
export function workspaceStatus(sessions: readonly Pick<ThreadRecord, 'status'>[]): SessionStatus | 'none' {
  if (sessions.some((s) => s.status === 'needs-you')) return 'needs-you'
  if (sessions.some((s) => s.status === 'working')) return 'working'
  if (sessions.some((s) => s.status === 'error')) return 'error'
  return sessions.length > 0 ? 'idle' : 'none'
}
