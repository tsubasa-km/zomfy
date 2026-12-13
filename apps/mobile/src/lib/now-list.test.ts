import { describe, expect, test } from 'bun:test'
import type { HarnessState, SessionInfo } from '@zomfy/protocol'
import type { PendingAsk } from './asks'
import { nowBadge, nowList, type NowHost } from './now-list'

const NOW = 200_000_000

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
  lastActivityAt: NOW - 1000,
  ...extra
})

const harness: HarnessState = {
  host: { id: 'local', label: 'Desk', platform: 'win32' },
  projects: [{ id: 'p1', name: 'zomfy', path: '/zomfy', kind: 'git' }],
  folders: [],
  floatingFolderId: 'float',
  projectGroups: []
}

const host = (hostId: string, sessions: SessionInfo[]): NowHost => ({ hostId, harness, sessions })

const ask = (hostId: string, sessionId: string, receivedAt: number): PendingAsk => ({
  key: `${hostId}/${sessionId}-${receivedAt}`,
  hostId,
  sessionId,
  askId: null,
  title: 'Write',
  input: null,
  options: [],
  questions: null,
  receivedAt
})

const keys = (items: ReturnType<typeof nowList>) => items.map((i) => `${i.group}:${i.kind === 'ask' ? i.ask.sessionId : i.session.id}`)

describe('the Now list', () => {
  test('orders asks, waiting, failed, Your turn and working across hosts, and leaves quiet threads out', () => {
    const items = nowList(
      [
        host('h1', [
          chat('asked', { status: 'needs-you' }),
          chat('waiting', { status: 'needs-you' }),
          chat('failed', { status: 'error' }),
          chat('turn-seen', { yourTurnSince: 5, seenAt: 6 }),
          chat('turn-new', { yourTurnSince: 4 }),
          chat('quiet', { yourTurnSince: 1, seenAt: 2, lastActivityAt: 0 }),
          chat('never-ran')
        ]),
        host('h2', [chat('running', { status: 'working' }), chat('wakes', { background: { tasks: [], wakeUps: [{ id: 'w', at: NOW + 1, recurring: false, prompt: '' }] } })])
      ],
      [ask('h1', 'asked', 1), ask('h1', 'asked', 2)],
      NOW
    )
    expect(keys(items)).toEqual([
      'ask:asked',
      'ask:asked',
      'answer:waiting',
      'failed:failed',
      'your-turn:turn-new',
      'your-turn:turn-seen',
      'working:running',
      'working:wakes'
    ])
    // Newest ask first; each item knows its project.
    const first = items[0]!
    expect(first.kind === 'ask' && first.ask.receivedAt).toBe(2)
    expect(first.project?.name).toBe('zomfy')
  })

  test('a helper folds into the thread that started it: its ask is listed, its row lifts the parent', () => {
    const items = nowList(
      [host('h1', [chat('lead', { yourTurnSince: 3 }), chat('helper', { parentId: 'lead', status: 'working' }), chat('done-helper', { parentId: 'lead', yourTurnSince: 9 })])],
      [],
      NOW
    )
    expect(keys(items)).toEqual(['working:lead'])

    const asked = nowList([host('h1', [chat('lead'), chat('helper', { parentId: 'lead', status: 'needs-you' })])], [ask('h1', 'helper', 1)], NOW)
    expect(keys(asked)).toEqual(['ask:helper'])
  })

  test('archived threads and workflow steps are left out', () => {
    const items = nowList([host('h1', [chat('a', { status: 'error', archived: true }), chat('w', { status: 'error', origin: 'workflow' })])], [], NOW)
    expect(items).toEqual([])
  })

  test('the badge counts what waits for an answer or failed, and marks an unseen Your turn', () => {
    const items = nowList([host('h1', [chat('waiting', { status: 'needs-you' }), chat('failed', { status: 'error' }), chat('turn', { yourTurnSince: 1 })])], [ask('h1', 'x', 1)], NOW)
    expect(nowBadge(items)).toEqual({ count: 3, yourTurn: true })
    expect(nowBadge([])).toEqual({ count: 0, yourTurn: false })
  })
})
