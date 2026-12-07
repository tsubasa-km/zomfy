import { useSyncExternalStore } from 'react'
import { foldedTurnPhase, type TurnPhase } from '@zomfy/protocol'
import type { ThreadRecord } from '@/features/threads'
import { phaseOf, threadNeedsPerson } from '@/lib/turn-phase'
import { cacheWarm } from '@/lib/glow-expiry'
import { t } from '@/i18n/i18n'

// The sidebar's chat list: every chat of every project, under its project, with whose turn it is
// on each row (docs/specs/threads-under-projects.md, docs/specs/turn-taking-states.md). A workflow's
// step chats and a side chat stay folded under the chat they work for.

export type ChatSectionId = 'pinned' | 'needs-answer' | 'your-turn' | 'working' | 'quiet' | 'archived'

export interface ChatNode {
  chat: ThreadRecord
  children: ThreadRecord[]
  /** The most pressing status of the chat and the chats under it. */
  status: ThreadRecord['status']
  /** Whose turn the chat is, lifted by a child that needs an answer, works or has background work. */
  phase: TurnPhase
}

const RANK: Record<ThreadRecord['status'], number> = { 'needs-you': 0, error: 1, working: 2, idle: 3 }

function parentOf(session: ThreadRecord): string | undefined {
  return session.parentId ?? session.sideOf
}

/** When the chat's latest turn started or ended; a chat that never ran one counts from when it was made. */
export function activityOf(session: ThreadRecord): number {
  return session.turnStartedAt ?? session.lastActivityAt ?? session.createdAt
}

/**
 * Top-level chats, each with the chats under it; a chat whose parent is not listed stands on its
 * own, as does one archived without its parent, or left out when its parent was archived: an
 * archived chat is on the Archived shelf only.
 */
export function chatTree(sessions: ThreadRecord[], phase: (s: ThreadRecord) => TurnPhase = (s) => phaseOf(s)): ChatNode[] {
  const byId = new Map(sessions.map((s) => [s.id, s]))
  const above = (s: ThreadRecord): ThreadRecord | undefined => {
    const up = byId.get(parentOf(s) ?? '')
    return up && Boolean(up.archived) === Boolean(s.archived) ? up : undefined
  }
  // The listed chat at the top of a chat's parents; a chat deeper than one level joins that one too.
  const rootOf = (s: ThreadRecord): ThreadRecord => {
    const seen = new Set([s.id])
    let at = s
    for (let up = above(at); up && !seen.has(up.id); up = above(at)) {
      seen.add(up.id)
      at = up
    }
    return at
  }
  const roots = new Map(sessions.map((s) => [s.id, rootOf(s)]))
  return sessions
    .filter((s) => roots.get(s.id) === s && !s.sideOf)
    .map((chat) => {
      // Children read in the order they were started: a workflow's steps, then its helpers.
      const children = sessions.filter((s) => s !== chat && roots.get(s.id) === chat).sort((a, b) => a.createdAt - b.createdAt)
      const status = [chat, ...children].reduce<ThreadRecord['status']>((top, s) => (RANK[s.status] < RANK[top] ? s.status : top), 'idle')
      return { chat, children, status, phase: foldedTurnPhase(phase(chat), children.map(phase)) }
    })
}

/**
 * The tree a search leaves: a chat that matches, or that has a chat under it that does. The chats
 * under it that match are `hits`, drawn under it, quieter than the chats the search found at the top.
 */
export function searchTree(nodes: ChatNode[], matches: (s: ThreadRecord) => boolean): (ChatNode & { hits: ThreadRecord[] })[] {
  return nodes.flatMap((node) => {
    const hits = node.children.filter(matches)
    return matches(node.chat) || hits.length > 0 ? [{ ...node, hits }] : []
  })
}

/**
 * The list cut by whose turn it is: what waits for the person's answer, what is their turn, what
 * is working (background work with it), then what has gone quiet. Pinned chats keep the order they
 * were pinned in; archived ones sit in their own shelf.
 */
export function chatSections(nodes: ChatNode[], pinned: string[]): { id: ChatSectionId; nodes: ChatNode[] }[] {
  const pinOrder = new Map(pinned.map((id, i) => [id, i]))
  const live = nodes.filter((n) => !n.chat.archived)
  const rest = live.filter((n) => !pinOrder.has(n.chat.id))
  const recent = (list: ChatNode[]) => [...list].sort((a, b) => activityOf(b.chat) - activityOf(a.chat))
  return [
    { id: 'pinned' as const, nodes: live.filter((n) => pinOrder.has(n.chat.id)).sort((a, b) => pinOrder.get(a.chat.id)! - pinOrder.get(b.chat.id)!) },
    { id: 'needs-answer' as const, nodes: recent(rest.filter((n) => n.phase === 'needs-answer')) },
    { id: 'your-turn' as const, nodes: recent(rest.filter((n) => n.phase === 'your-turn')) },
    // A turn running sits above background work, which goes on by itself.
    { id: 'working' as const, nodes: [...recent(rest.filter((n) => n.phase === 'working')), ...recent(rest.filter((n) => n.phase === 'background'))] },
    { id: 'quiet' as const, nodes: recent(rest.filter((n) => n.phase === 'quiet')) },
    { id: 'archived' as const, nodes: recent(nodes.filter((n) => n.chat.archived)) }
  ].filter((section) => section.nodes.length > 0)
}

/** The pinned chats' ids, in the order they were pinned. */
export function pinnedThreads(sessions: readonly ThreadRecord[]): string[] {
  return sessions
    .filter((s) => s.pinnedAt)
    .sort((a, b) => a.pinnedAt! - b.pinnedAt!)
    .map((s) => s.id)
}

/** The most recently active first (when a turn last started or ended). */
export function byRecency(a: ChatNode, b: ChatNode): number {
  return activityOf(b.chat) - activityOf(a.chat)
}

/** How pressing a thread is to the person, for a folded project's mark: their move first. */
const PROJECT_MARK_RANK: Readonly<Record<TurnPhase, number>> = {
  'needs-answer': 0,
  'your-turn': 1,
  working: 2,
  background: 3,
  quiet: 4
}

/**
 * The thread a folded project shows the mark of (docs/specs/threads-under-projects.md): one that
 * needs an answer, else the person's turn, else one working, else one with background work; none
 * when every thread is quiet.
 */
export function mostPressing(nodes: readonly ChatNode[]): ChatNode | null {
  let top: ChatNode | null = null
  for (const node of nodes) {
    if (node.phase === 'quiet') continue
    if (!top || PROJECT_MARK_RANK[node.phase] < PROJECT_MARK_RANK[top.phase]) top = node
  }
  return top
}

/**
 * Whether a thread's row glows (docs/specs/threads-under-projects.md): exactly when its thread view
 * would, by threadNeedsPerson. `ownPhase` is the thread's own phase, not lifted by the threads under
 * it; `status` is lifted, as a helper's ask shows in its parent's thread.
 */
export function rowGlows(ownPhase: TurnPhase, status: ThreadRecord['status'], warm = true): boolean {
  return threadNeedsPerson(ownPhase, status === 'needs-you', warm)
}

/**
 * Whether the cache behind a row's glow is warm (docs/specs/composer-waiting-glow.md): the asking
 * chats' when an ask waits in the row (its own or a helper's under it), else the chat's own.
 */
export function rowGlowWarm(chat: ThreadRecord, children: readonly ThreadRecord[], now: number): boolean {
  const asking = [chat, ...children].filter((s) => s.status === 'needs-you')
  return asking.length > 0 ? asking.some((s) => cacheWarm(s, now)) : cacheWarm(chat, now)
}

/**
 * The live threads cut by project card (docs/specs/threads-under-projects.md), in `order`, each
 * card's threads pinned first (in pin order), then most recent first; the threads of no project
 * (`keyOf` null, or a project not in `order`) after them. A project with no thread is kept, so it
 * still shows.
 */
export function projectGroups(
  nodes: readonly ChatNode[],
  pinned: readonly string[],
  keyOf: (chat: ThreadRecord) => string | null,
  order: readonly string[]
): { projects: { key: string; nodes: ChatNode[] }[]; loose: ChatNode[] } {
  const pinOrder = new Map(pinned.map((id, i) => [id, i]))
  const live = nodes.filter((n) => !n.chat.archived)
  const byKey = new Map<string, ChatNode[]>(order.map((key) => [key, []]))
  const loose: ChatNode[] = []
  for (const node of live) {
    const key = keyOf(node.chat)
    const list = key === null ? undefined : byKey.get(key)
    if (list) list.push(node)
    else loose.push(node)
  }
  const sorted = (list: ChatNode[]) => {
    const pins = list.filter((n) => pinOrder.has(n.chat.id)).sort((a, b) => pinOrder.get(a.chat.id)! - pinOrder.get(b.chat.id)!)
    return [...pins, ...list.filter((n) => !pinOrder.has(n.chat.id)).sort(byRecency)]
  }
  return {
    projects: order.map((key) => ({ key, nodes: sorted(byKey.get(key)!) })),
    loose: sorted(loose)
  }
}

/** The latest activity among a card's threads and the threads under them; 0 with none. */
export function cardActivity(nodes: readonly ChatNode[]): number {
  let latest = 0
  for (const node of nodes) {
    for (const chat of [node.chat, ...node.children]) latest = Math.max(latest, activityOf(chat))
  }
  return latest
}

/**
 * The cards in the order the sidebar stacks them (docs/specs/threads-under-projects.md): newest
 * activity first, the no-project card among them like any other; cards with no thread after, in the
 * order given. Pinned threads do not lift their card.
 */
export function cardsByActivity<T extends { nodes: readonly ChatNode[] }>(cards: readonly T[]): T[] {
  const latest = new Map(cards.map((card) => [card, card.nodes.length > 0 ? cardActivity(card.nodes) : -1]))
  return [...cards].sort((a, b) => latest.get(b)! - latest.get(a)!)
}

export function chatSectionLabel(id: ChatSectionId): string {
  switch (id) {
    case 'pinned':
      return t('Pinned')
    case 'needs-answer':
      return t('Needs your answer')
    case 'your-turn':
      return t('Your turn')
    case 'working':
      return t('Working')
    case 'quiet':
      return t('Quiet')
    case 'archived':
      return t('Archived')
  }
}

/** "now", "5m", "3h", "2d", then a date: short enough for a row's corner. */
export function compactAge(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000)
  if (minutes < 1) return t('now')
  if (minutes < 60) return t('{n}m', { n: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('{n}h', { n: hours })
  const days = Math.floor(hours / 24)
  if (days < 30) return t('{n}d', { n: days })
  return new Date(then).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** How long a turn has run: "3s", "5m", "2h", for a working chat's status. */
export function elapsed(then: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - then) / 1000))
  if (seconds < 60) return t('{n}s', { n: seconds })
  return compactAge(then, now)
}

// One shared clock for every row's age, so a long list costs one timer.
const TICK_MS = 30_000
let now = Date.now()
const tickListeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null

function subscribeTick(listener: () => void): () => void {
  tickListeners.add(listener)
  if (timer === null) {
    now = Date.now()
    timer = setInterval(() => {
      now = Date.now()
      for (const each of tickListeners) each()
    }, TICK_MS)
  }
  return () => {
    tickListeners.delete(listener)
    if (tickListeners.size === 0 && timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }
}

/** The time, refreshed twice a minute while something shows it. */
export function useCoarseNow(): number {
  return useSyncExternalStore(subscribeTick, () => now)
}
