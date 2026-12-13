// The Now screen's list (docs/specs/mobile/catch-up-2026-12.md, change 1): everything that needs the
// person, across hosts, most urgent first: the asks this phone holds (answerable in place), threads
// waiting for an answer the phone was not asked, failed turns, Your turn (unseen first), then the
// threads still working, quieter. Helpers fold into the thread that started them
// (docs/specs/child-threads-report-home.md): their asks are listed, their rows are not.

import { foldedTurnPhase, turnPhase, type HarnessState, type Project, type SessionInfo, type TurnPhase } from '@zomfy/protocol'
import type { PendingAsk } from './asks'
import { visibleChat } from './host-tree'

export interface NowHost {
  hostId: string
  harness: HarnessState | null
  sessions: readonly SessionInfo[]
}

/** Where an item sits, in this order on the screen. */
export type NowGroup = 'ask' | 'answer' | 'failed' | 'your-turn' | 'working'

interface NowBase {
  key: string
  hostId: string
  group: NowGroup
  /** The thread the item opens; null for an ask whose chat the host has not listed. */
  session: SessionInfo | null
  project: Project | null
}

export type NowItem =
  | (NowBase & { kind: 'ask'; ask: PendingAsk })
  | (NowBase & { kind: 'thread'; session: SessionInfo; phase: TurnPhase; unseen: boolean })

export const NOW_GROUPS: readonly NowGroup[] = ['ask', 'answer', 'failed', 'your-turn', 'working']

const recency = (s: SessionInfo): number => s.lastActivityAt ?? s.createdAt

const unseen = (s: SessionInfo): boolean => s.yourTurnSince != null && !(s.seenAt != null && s.seenAt >= s.yourTurnSince)

/** The order inside a group: newest first; Your turn puts what the person has not seen first. */
function compare(a: NowItem, b: NowItem): number {
  if (a.kind === 'ask' && b.kind === 'ask') return b.ask.receivedAt - a.ask.receivedAt
  if (a.kind === 'thread' && b.kind === 'thread') {
    if (a.group === 'your-turn' && a.unseen !== b.unseen) return a.unseen ? -1 : 1
    if (a.group === 'your-turn') return (b.session.yourTurnSince ?? 0) - (a.session.yourTurnSince ?? 0)
    return recency(b.session) - recency(a.session)
  }
  return 0
}

export function nowList(hosts: readonly NowHost[], asks: readonly PendingAsk[], now = Date.now()): NowItem[] {
  const items: NowItem[] = []
  for (const host of hosts) {
    const projectOf = (s: SessionInfo | null): Project | null =>
      (s?.projectId && host.harness?.projects.find((p) => p.id === s.projectId)) || null
    const byId = new Map(host.sessions.map((s) => [s.id, s]))
    const hostAsks = asks.filter((a) => a.hostId === host.hostId)
    const asked = new Set(hostAsks.map((a) => a.sessionId))

    for (const ask of hostAsks) {
      const session = byId.get(ask.sessionId) ?? null
      items.push({ kind: 'ask', key: ask.key, hostId: host.hostId, group: 'ask', ask, session, project: projectOf(session) })
    }

    const shown = host.sessions.filter(visibleChat)
    const children = new Map<string, SessionInfo[]>()
    for (const s of shown) {
      if (s.parentId && byId.has(s.parentId)) children.set(s.parentId, [...(children.get(s.parentId) ?? []), s])
    }
    for (const s of shown) {
      if (s.parentId && byId.has(s.parentId)) continue
      const kids = children.get(s.id) ?? []
      const phase = foldedTurnPhase(
        turnPhase(s, now),
        kids.map((k) => turnPhase(k, now))
      )
      const group = groupOf(s, phase, asked.has(s.id) || kids.some((k) => asked.has(k.id)))
      if (!group) continue
      items.push({ kind: 'thread', key: `${host.hostId}/${s.id}`, hostId: host.hostId, group, session: s, project: projectOf(s), phase, unseen: unseen(s) })
    }
  }
  return NOW_GROUPS.flatMap((group) => items.filter((item) => item.group === group).sort(compare))
}

/** A thread's group, or null when it does not need the person (Quiet, or its ask is listed). */
function groupOf(s: SessionInfo, phase: TurnPhase, hasAskHere: boolean): NowGroup | null {
  if (s.status === 'error') return 'failed'
  switch (phase) {
    case 'needs-answer':
      return hasAskHere ? null : 'answer'
    case 'working':
    case 'background':
      return 'working'
    case 'your-turn':
      return 'your-turn'
    case 'quiet':
      return null
  }
}

/** The Now tab's mark: how many wait for an answer or failed, and whether a Your turn is unseen. */
export function nowBadge(items: readonly NowItem[]): { count: number; yourTurn: boolean } {
  return {
    count: items.filter((i) => i.group === 'ask' || i.group === 'answer' || i.group === 'failed').length,
    yourTurn: items.some((i) => i.kind === 'thread' && i.group === 'your-turn' && i.unseen)
  }
}
