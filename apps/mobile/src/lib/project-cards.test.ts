import { describe, expect, test } from 'bun:test'
import type { Folder, HarnessState, SessionInfo } from '@zomfy/protocol'
import { archivedNodes, cardNamed, mostPressing, projectCards, type CardsHost } from './project-cards'

const NOW = 200_000_000

const folder = (id: string, projectId: string | null, isPrimary = false): Folder => ({ id, projectId, name: id, path: `/${id}`, branch: id === 'wt' ? 'feat/x' : null, isPrimary, createdAt: 0 })

const chat = (id: string, extra: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  projectId: 'p1',
  agent: 'claude',
  options: { model: null, permissionMode: 'default', effort: null },
  folderId: 'main',
  cwd: '/',
  title: id,
  status: 'idle',
  createdAt: 0,
  turnStartedAt: null,
  lastActivityAt: NOW - 100_000,
  ...extra
})

const harness = (): HarnessState => ({
  host: { id: 'local', label: 'Desk', platform: 'win32' },
  projects: [
    { id: 'p1', name: 'zomfy', path: '/zomfy', kind: 'git', sortOrder: 1 },
    { id: 'p2', name: 'empty', path: '/empty', kind: 'git', sortOrder: 0 }
  ],
  folders: [folder('main', 'p1', true), folder('wt', 'p1'), folder('float', null)],
  floatingFolderId: 'float',
  projectGroups: []
})

const host = (hostId: string, sessions: SessionInfo[]): CardsHost => ({ hostId, harness: harness(), sessions })

describe('project cards', () => {
  test('pinned first in pin order, then recent; helpers under their thread; worktree as a suffix', () => {
    const [card] = projectCards(
      [
        host('h1', [
          chat('old', { lastActivityAt: NOW - 50_000 }),
          chat('new', { lastActivityAt: NOW - 1000, folderId: 'wt' }),
          chat('pin-b', { pinnedAt: 20, lastActivityAt: 1 }),
          chat('pin-a', { pinnedAt: 10, lastActivityAt: 2 }),
          chat('helper', { parentId: 'old', status: 'working', createdAt: 5 }),
          chat('step', { origin: 'workflow' }),
          chat('gone', { archived: true })
        ])
      ],
      NOW
    )
    expect(card!.project?.id).toBe('p1')
    expect(card!.nodes.map((n) => n.chat.id)).toEqual(['pin-a', 'pin-b', 'new', 'old'])
    expect(card!.nodes.find((n) => n.chat.id === 'new')!.suffix).toBe('feat/x')
    const old = card!.nodes.find((n) => n.chat.id === 'old')!
    expect(old.children.map((c) => c.id)).toEqual(['helper'])
    // The working helper lifts its thread, and the card's mark.
    expect(old.phase).toBe('working')
    expect(card!.mark?.chat.id).toBe('old')
  })

  test('newest card first across hosts; no-project chats get a card; empty projects fold at the end', () => {
    const cards = projectCards(
      [
        host('h1', [chat('a', { lastActivityAt: NOW - 9000 })]),
        host('h2', [chat('b', { lastActivityAt: NOW - 10 }), chat('quick', { projectId: null, folderId: 'float', lastActivityAt: NOW - 5 })]),
        { hostId: 'h3', harness: null, sessions: [chat('offline')] }
      ],
      NOW
    )
    expect(cards.map((c) => c.key)).toEqual(['h2/none', 'h2/p1', 'h1/p1', 'h1/p2', 'h2/p2'])
    expect(cards.at(-1)!.nodes).toEqual([])
  })

  test('a Master chat shows only while it needs the person', () => {
    const [card] = projectCards([host('h1', [chat('master-quiet', { origin: 'master' }), chat('master-asks', { origin: 'master', status: 'needs-you' })])], NOW)
    expect(card!.nodes.map((n) => n.chat.id)).toEqual(['master-asks'])
  })

  test('the archived shelf holds every host’s archived threads, newest first', () => {
    const shelf = archivedNodes([host('h1', [chat('x', { archived: true, lastActivityAt: 1 })]), host('h2', [chat('y', { archived: true, lastActivityAt: 2 }), chat('z')])], NOW)
    expect(shelf.map((n) => `${n.hostId}/${n.chat.id}`)).toEqual(['h2/y', 'h1/x'])
  })

  test('a #project link names its card on its host, by name or shown name', () => {
    const card = { hostId: 'h1', project: { id: 'p1', name: 'zomfy', path: '/', kind: 'git' as const, displayName: 'Zomfy app' } }
    expect(cardNamed(card, 'h1/zomfy')).toBe(true)
    expect(cardNamed(card, 'h1/Zomfy app')).toBe(true)
    expect(cardNamed(card, 'h2/zomfy')).toBe(false)
    expect(cardNamed({ hostId: 'h1', project: null }, 'h1/zomfy')).toBe(false)
    expect(cardNamed(card, 'zomfy')).toBe(false)
  })

  test('a folded card shows the person’s move first', () => {
    expect(mostPressing([{ phase: 'working' as const }, { phase: 'your-turn' as const }, { phase: 'quiet' as const }])?.phase).toBe('your-turn')
    expect(mostPressing([{ phase: 'quiet' as const }])).toBeNull()
  })
})
