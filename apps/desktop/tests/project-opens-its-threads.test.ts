import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import type { ThreadRecord } from '../src/features/threads'
import type { ProjectRef } from '../src/features/projects'
import { PROJECT_THREAD_TABS, withProjectThreads } from '../src/lib/project-threads-to-open'
import { heldInAnyWindow } from '../src/lib/window-holds'
import type { WindowLayout } from '../src/features/layout'

// docs/specs/project-opens-its-threads.md: a pane opening a project takes its remembered tabs, then its threads.

const thread = (id: string, over: Partial<ThreadRecord> = {}): ThreadRecord =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the fields the rule reads.
  ({ id, title: id, hostId: 'local', folderId: 'w1', projectId: 'p1', createdAt: 1, turnStartedAt: null, ...over }) as ThreadRecord

const p1: ProjectRef = { hostId: 'local', projectId: 'p1' }
const byIds = (a: ProjectRef, b: ProjectRef) => a.hostId === b.hostId && a.projectId === b.projectId
const none = { tabOrder: [], activeTabId: null }
const free = { elsewhere: () => false }

describe('which threads a project opens as tabs', () => {
  test('the card order: pinned first, then most recent; the most recent in front', () => {
    const threads = [thread('old', { lastActivityAt: 10 }), thread('new', { lastActivityAt: 90 }), thread('pin', { pinnedAt: 1, lastActivityAt: 5 }), thread('mid', { lastActivityAt: 50 })]
    expect(withProjectThreads(none, p1, threads, byIds, free)).toEqual({ tabOrder: ['pin', 'new', 'mid', 'old'], activeTabId: 'new' })
  })

  test('the top-level rows only: no archived, helper, side chat, workflow step, Master chat, Manager or other project', () => {
    const threads = [
      thread('mine'),
      thread('worktree', { folderId: 'w2' }),
      thread('other', { projectId: 'p2' }),
      thread('archived', { archived: true }),
      thread('helper', { parentId: 'mine' }),
      thread('side', { sideOf: 'mine' }),
      thread('step', { origin: 'workflow', parentId: 'mine' }),
      thread('master', { origin: 'master' }),
      thread('manager', { role: 'manager' })
    ]
    expect([...withProjectThreads(none, p1, threads, byIds, free).tabOrder].sort()).toEqual(['mine', 'worktree'])
  })

  test(`at most ${PROJECT_THREAD_TABS}, the first rows of the card`, () => {
    const threads = Array.from({ length: 15 }, (_, i) => thread(`t${i}`, { lastActivityAt: 100 - i }))
    const opened = withProjectThreads(none, p1, threads, byIds, free)
    expect(opened.tabOrder).toEqual(threads.slice(0, PROJECT_THREAD_TABS).map((t) => t.id))
  })

  test('the thread that opened the project is in front, and opens even past the limit or when it is a helper', () => {
    const threads = [...Array.from({ length: 12 }, (_, i) => thread(`t${i}`, { lastActivityAt: 100 - i })), thread('helper', { parentId: 't0' })]
    expect(withProjectThreads(none, p1, threads, byIds, { ...free, opener: 't11' })).toMatchObject({ activeTabId: 't11' })
    expect(withProjectThreads(none, p1, threads, byIds, { ...free, opener: 't11' }).tabOrder).toHaveLength(PROJECT_THREAD_TABS + 1)
    const helper = withProjectThreads(none, p1, threads, byIds, { ...free, opener: 'helper' })
    expect(helper.activeTabId).toBe('helper')
    expect(helper.tabOrder.at(-1)).toBe('helper')
  })

  test('remembered tabs come first and are not repeated nor counted; the most recent thread is in front, not the remembered one', () => {
    const threads = [thread('a', { lastActivityAt: 90 }), thread('b', { lastActivityAt: 50 })]
    const remembered = { tabOrder: ['term', 'b'], activeTabId: 'term' }
    expect(withProjectThreads(remembered, p1, threads, byIds, free)).toEqual({ tabOrder: ['term', 'b', 'a'], activeTabId: 'a' })
  })

  test('the most recent thread stays in front when it is already among the remembered tabs', () => {
    const threads = [thread('a', { lastActivityAt: 90 }), thread('b', { lastActivityAt: 50 })]
    expect(withProjectThreads({ tabOrder: ['a'], activeTabId: 'a' }, p1, threads, byIds, free)).toEqual({ tabOrder: ['a', 'b'], activeTabId: 'a' })
  })

  test('threads another pane or window holds stay there; the opener comes anyway', () => {
    const threads = [thread('a', { lastActivityAt: 90 }), thread('b', { lastActivityAt: 50 }), thread('c', { lastActivityAt: 10 })]
    const elsewhere = (id: string) => id === 'a' || id === 'c'
    expect(withProjectThreads(none, p1, threads, byIds, { elsewhere })).toEqual({ tabOrder: ['b'], activeTabId: 'b' })
    expect(withProjectThreads(none, p1, threads, byIds, { elsewhere, opener: 'c' })).toEqual({ tabOrder: ['b', 'c'], activeTabId: 'c' })
  })

  test('a project with no threads keeps what it remembered, or opens empty', () => {
    expect(withProjectThreads({ tabOrder: ['term'], activeTabId: 'term' }, p1, [], byIds, free)).toEqual({ tabOrder: ['term'], activeTabId: 'term' })
    expect(withProjectThreads(none, p1, [], byIds, free)).toEqual({ tabOrder: [], activeTabId: null })
  })

  test('No project opens no threads but the one that opened it', () => {
    const threads = [thread('quick', { projectId: null }), thread('q2', { projectId: null })]
    expect(withProjectThreads(none, null, threads, byIds, { ...free, opener: 'quick' })).toEqual({ tabOrder: ['quick'], activeTabId: 'quick' })
  })
})

describe('which window holds a tab', () => {
  const group = (id: string, tabOrder: string[]) => ({ id, tabOrder, recentTabIds: [], activeTabId: tabOrder[0] ?? null })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the fields the rule reads.
  const layout = (...groups: ReturnType<typeof group>[]) => ({ root: { type: 'leaf', groupId: groups[0]!.id }, groups: Object.fromEntries(groups.map((g) => [g.id, g])), focusedGroupId: groups[0]!.id }) as unknown as WindowLayout
  const layouts = { window: layout(group('g1', ['a']), group('g2', ['b'])), 'pane-1': layout(group('g3', ['c'])), floating: layout(group('g4', ['d'])) }

  test("a pane of the main window or a pane window; the floating panel's are no window's", () => {
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => heldInAnyWindow(layouts, id))).toEqual([true, true, true, false, false])
  })

  test('leaving out the pane that gives its tabs up', () => {
    expect(heldInAnyWindow(layouts, 'a', { key: 'window', groupId: 'g1' })).toBe(false)
    expect(heldInAnyWindow(layouts, 'b', { key: 'window', groupId: 'g1' })).toBe(true)
  })
})

describe('opening a project in the window', () => {
  // In a process of its own: the scenario loads the navigation with browser globals, which bun would keep for every file.
  test('switching, dropping a thread on an edge or an empty pane, clicking a thread', async () => {
    const child = Bun.spawn([process.execPath, 'test', './tests/project-opens-its-threads.scenario.ts'], {
      cwd: join(import.meta.dir, '..'),
      stdout: 'pipe',
      stderr: 'pipe',
      windowsHide: true
    })
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    if (exit !== 0) console.error(out + err)
    expect(exit).toBe(0)
    expect(err).toMatch(/\b5 pass\b/)
  }, 60_000)
})
