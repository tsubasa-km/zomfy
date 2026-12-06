import { describe, expect, test } from 'bun:test'
import type { ThreadRecord } from '@/features/threads'
import { parseChatMentions, projectMentionText, threadMentionText } from '../src/lib/chat-mentions.ts'
import { latestProjectThread } from '../src/lib/project-drop.ts'

// docs/specs/thread-and-project-mentions.md, docs/specs/project-drag-to-panes.md

const ID = '6f1c2a9e-1111-4222-8333-944455556666'

describe('project and thread mentions', () => {
  test('a dropped project or thread is written as its link with a space after it', () => {
    expect(projectMentionText('acp harness')).toBe('[acp harness](zomfy://project/acp%20harness) ')
    expect(threadMentionText('Fix #12 @ home', ID)).toBe(`[Fix #12 @ home](zomfy://thread/${ID}) `)
  })

  test('the composer and the bubble read them back as chips with their names', () => {
    const text = `Look at ${projectMentionText('acp harness')}and ${threadMentionText('Fix #12 @ home', ID)}`
    const mentions = parseChatMentions(text)
    expect(mentions.map((m) => [m.kind, m.label, m.sourceId])).toEqual([
      ['project', 'acp harness', undefined],
      ['thread', 'Fix #12 @ home', ID]
    ])
    expect(text.slice(mentions[1]!.from, mentions[1]!.to)).toBe(threadMentionText('Fix #12 @ home', ID).trim())
  })

  test('a sent message may end with one; a draft still being typed may not', () => {
    const text = `see @thread:T#${ID}`
    expect(parseChatMentions(text)).toEqual([])
    expect(parseChatMentions(text, { sent: true }).map((m) => m.kind)).toEqual(['thread'])
    expect(parseChatMentions('@project:x', { sent: true }).map((m) => m.kind)).toEqual(['project'])
  })

  test('they are not read as files, and an email is not a mention', () => {
    expect(parseChatMentions('@project:x @thread:y#abc ', {}).map((m) => m.kind)).toEqual(['project', 'thread'])
    expect(parseChatMentions('mail me@project:x ')).toEqual([])
  })
})

describe('the thread a dropped project opens', () => {
  const workspaces = [
    { id: 'main', hostId: 'local', projectId: 'p' },
    { id: 'tree', hostId: 'local', projectId: 'p' },
    { id: 'wsl-main', hostId: 'wsl:ubuntu', projectId: 'p2' },
    { id: 'other', hostId: 'local', projectId: 'q' }
  ]
  // The daemon states each thread's project: its folder's (docs/refactor/plan/thread-place.md, C1).
  const s = (id: string, workspaceId: string, at: number, extra: Partial<ThreadRecord> = {}): ThreadRecord =>
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fields the rule reads.
    ({ id, title: id, status: 'idle', createdAt: 0, turnStartedAt: null, lastActivityAt: at, hostId: 'local', folderId: workspaceId, projectId: workspaces.find((w) => w.id === workspaceId)?.projectId ?? null, items: [], loaded: true, ...extra }) as ThreadRecord

  test('the most recent live top-level thread, across its worktrees and hosts', () => {
    const sessions = [
      s('old', 'main', 1),
      s('tree', 'tree', 5),
      s('elsewhere', 'other', 99),
      s('archived', 'main', 50, { archived: true }),
      s('side', 'main', 60, { sideOf: 'old' }),
      s('helper', 'main', 70, { parentId: 'old' }),
      s('wsl', 'wsl-main', 8, { hostId: 'wsl:ubuntu' })
    ]
    expect(latestProjectThread(sessions, [{ hostId: 'local', projectId: 'p' }])?.id).toBe('tree')
    expect(latestProjectThread(sessions, [{ hostId: 'local', projectId: 'p' }, { hostId: 'wsl:ubuntu', projectId: 'p2' }])?.id).toBe('wsl')
  })

  test('none when the project has no thread, so the New thread screen opens', () => {
    expect(latestProjectThread([s('elsewhere', 'other', 1)], [{ hostId: 'local', projectId: 'p' }])).toBeNull()
  })
})
