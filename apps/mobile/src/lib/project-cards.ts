// The Projects tab (docs/specs/mobile/catch-up-2026-12.md, change 5), after the desktop's stack of
// project cards (docs/specs/threads-under-projects.md): one list across hosts, a card per host
// project (and one per host for chats in no project), newest activity first, projects with no
// threads folded at the end. In a card, pinned threads first in the order they were pinned, then the
// most recent; helpers fold under the thread that started them; a worktree's name is a suffix on its
// rows; a Master chat shows only while it needs the person; workflow steps never show. Archived threads
// sit on one shelf at the end.

import { foldedTurnPhase, turnPhase, type Folder, type HarnessState, type Project, type SessionInfo, type TurnPhase } from '@zomfy/protocol'
import { folderLabel } from './host-tree'

export interface CardsHost {
  hostId: string
  harness: HarnessState | null
  sessions: readonly SessionInfo[]
}

export interface ThreadNode {
  hostId: string
  chat: SessionInfo
  /** Helpers and workers it started, oldest first, as their own rows under it. */
  children: SessionInfo[]
  /** Its own state lifted by a child that needs an answer, works or has background work. */
  phase: TurnPhase
  /** The worktree's name when the thread is not in the project's own checkout. */
  suffix: string | null
}

export interface ProjectCard {
  key: string
  hostId: string
  /** null: the host's chats in no project. */
  project: Project | null
  nodes: ThreadNode[]
  /** The thread whose mark its folded header shows: the most pressing; null when all are quiet. */
  mark: ThreadNode | null
  activity: number
}

const activityOf = (s: SessionInfo): number => s.turnStartedAt ?? s.lastActivityAt ?? s.createdAt

/** How pressing a thread is to the person, for a folded card's mark: their move first. */
const MARK_RANK: Readonly<Record<TurnPhase, number>> = { 'needs-answer': 0, 'your-turn': 1, working: 2, background: 3, quiet: 4 }

export function mostPressing<T extends { phase: TurnPhase }>(nodes: readonly T[]): T | null {
  let top: T | null = null
  for (const node of nodes) if (node.phase !== 'quiet' && (top === null || MARK_RANK[node.phase] < MARK_RANK[top.phase])) top = node
  return top
}

/** Pinned first (in the order they were pinned), then the most recently active. */
export function byPinThenRecency(a: ThreadNode, b: ThreadNode): number {
  const pa = a.chat.pinnedAt ?? null
  const pb = b.chat.pinnedAt ?? null
  if (pa !== null || pb !== null) return pa === null ? 1 : pb === null ? -1 : pa - pb
  return activityOf(b.chat) - activityOf(a.chat)
}

/** The threads of one host as rows: top-level threads with their helpers under them. */
export function threadNodes(host: CardsHost, archived: boolean, now: number): ThreadNode[] {
  const shown = host.sessions.filter((s) => s.origin !== 'workflow' && s.folderId !== null && Boolean(s.archived) === archived)
  const byId = new Map(shown.map((s) => [s.id, s]))
  const folders = new Map((host.harness?.folders ?? []).map((f) => [f.id, f]))
  const suffix = (s: SessionInfo): string | null => {
    const folder: Folder | undefined = folders.get(s.folderId!)
    return folder && !folder.isPrimary && folder.projectId !== null ? folderLabel(folder) : null
  }
  return shown
    .filter((s) => !(s.parentId && byId.has(s.parentId)))
    .map((chat) => {
      const children = shown.filter((s) => s.parentId === chat.id).sort((a, b) => a.createdAt - b.createdAt)
      const phase = foldedTurnPhase(turnPhase(chat, now), children.map((c) => turnPhase(c, now)))
      return { hostId: host.hostId, chat, children, phase, suffix: suffix(chat) }
    })
    // A Master chat is the Master's: it shows here only while it needs the person.
    .filter((node) => node.chat.origin !== 'master' || node.phase === 'needs-answer')
}

export function projectCards(hosts: readonly CardsHost[], now = Date.now()): ProjectCard[] {
  const cards: ProjectCard[] = []
  for (const host of hosts) {
    if (!host.harness) continue
    const nodes = threadNodes(host, false, now)
    const projects = [...host.harness.projects].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    const known = new Set(projects.map((p) => p.id))
    // A thread whose project this host does not list goes with the chats in no project.
    const projectOf = (node: ThreadNode): string | null => (node.chat.projectId && known.has(node.chat.projectId) ? node.chat.projectId : null)
    for (const project of [...projects, null]) {
      const mine = nodes.filter((n) => projectOf(n) === (project?.id ?? null))
      if (project === null && mine.length === 0) continue
      mine.sort(byPinThenRecency)
      cards.push({
        key: `${host.hostId}/${project?.id ?? 'none'}`,
        hostId: host.hostId,
        project,
        nodes: mine,
        mark: mostPressing(mine),
        activity: mine.reduce((top, n) => Math.max(top, activityOf(n.chat), ...n.children.map(activityOf)), 0)
      })
    }
  }
  // Newest activity first; projects with no threads at the end, in their own order.
  const live = cards.filter((c) => c.nodes.length > 0).sort((a, b) => b.activity - a.activity)
  return [...live, ...cards.filter((c) => c.nodes.length === 0)]
}

/**
 * Whether a card is the one a `#project` link names: `<hostId>/<name>`, the name as the project's
 * own name or the name it is shown by (docs/specs/mention-sigils.md: project/<project name>).
 */
export function cardNamed(card: Pick<ProjectCard, 'hostId' | 'project'>, focus: string): boolean {
  const slash = focus.indexOf('/')
  if (slash < 0 || !card.project || focus.slice(0, slash) !== card.hostId) return false
  const name = focus.slice(slash + 1)
  return card.project.name === name || card.project.displayName === name
}

/** The Archived shelf: every host's archived threads, the most recent first. */
export function archivedNodes(hosts: readonly CardsHost[], now = Date.now()): ThreadNode[] {
  return hosts.flatMap((host) => threadNodes(host, true, now)).sort((a, b) => activityOf(b.chat) - activityOf(a.chat))
}
