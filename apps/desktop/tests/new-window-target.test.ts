import { describe, expect, test } from 'bun:test'
import { newWindowForSidebarItem, newWindowForTab } from '../src/lib/new-window-target'
import { releasedOutside } from '../src/lib/pointer-drag'
import type { ThreadRecord } from '@/features/threads'
const session = (id: string, workspaceId: string, extra: Partial<ThreadRecord> = {}): ThreadRecord =>
  ({ id, workspaceId, hostId: 'local', title: id, status: 'idle', createdAt: 1, updatedAt: 1, ...extra }) as unknown as ThreadRecord

const workspaces = [
  { id: 'w-main', hostId: 'local', projectId: 'p1', isPrimary: true },
  { id: 'w-feat', hostId: 'local', projectId: 'p1' },
  { id: 'w-empty', hostId: 'local', projectId: 'p2', isPrimary: true }
]

describe('a drag released outside the window', () => {
  test('counts as outside only past an edge of the viewport', () => {
    const size = { width: 800, height: 600 }
    expect(releasedOutside({ x: 10, y: 10 }, size)).toBe(false)
    expect(releasedOutside({ x: 799, y: 599 }, size)).toBe(false)
    expect(releasedOutside({ x: -1, y: 10 }, size)).toBe(true)
    expect(releasedOutside({ x: 10, y: -4 }, size)).toBe(true)
    expect(releasedOutside({ x: 800, y: 10 }, size)).toBe(true)
    expect(releasedOutside({ x: 10, y: 650 }, size)).toBe(true)
  })
})

describe('what opens in the new window', () => {
  test('a chat tab opens its workspace with that chat in front', () => {
    expect(newWindowForTab({ tabId: 's1', kind: 'chat' }, () => 'w-feat')).toEqual({ workspaceId: 'w-feat', sessionId: 's1' })
  })

  test('a terminal or file tab opens its workspace', () => {
    expect(newWindowForTab({ tabId: 't1', kind: 'terminal' }, () => 'w-main')).toEqual({ workspaceId: 'w-main' })
  })

  test('the New thread tab belongs to no workspace and opens nothing', () => {
    expect(newWindowForTab({ tabId: 'start', kind: 'start' }, () => null)).toBeNull()
  })

  test('a thread row opens its workspace with the thread in front', () => {
    const sessions = [session('s1', 'w-feat')]
    const item = { kind: 'workspace' as const, id: 'w-feat', hostId: 'local', sessionId: 's1' }
    expect(newWindowForSidebarItem(item, sessions, workspaces)).toEqual({ workspaceId: 'w-feat', sessionId: 's1' })
  })

  test('a side chat row opens the chat it came from', () => {
    const sessions = [session('main', 'w-main'), session('side', 'w-main', { sideOf: 'main' })]
    const item = { kind: 'workspace' as const, id: 'w-main', hostId: 'local', sessionId: 'side' }
    expect(newWindowForSidebarItem(item, sessions, workspaces)).toEqual({ workspaceId: 'w-main', sessionId: 'main' })
  })

  test("a project card opens the project's latest thread", () => {
    const sessions = [session('old', 'w-main', { lastActivityAt: 1 }), session('new', 'w-feat', { lastActivityAt: 5 })]
    const item = { kind: 'project' as const, id: 'p1', hostId: 'local' }
    expect(newWindowForSidebarItem(item, sessions, workspaces)).toEqual({ workspaceId: 'w-feat', sessionId: 'new' })
  })

  test('a project with no thread opens its main checkout', () => {
    const item = { kind: 'project' as const, id: 'p2', hostId: 'local' }
    expect(newWindowForSidebarItem(item, [], workspaces)).toEqual({ workspaceId: 'w-empty' })
  })

  test('an unknown workspace opens nothing', () => {
    const item = { kind: 'workspace' as const, id: 'gone', hostId: 'local' }
    expect(newWindowForSidebarItem(item, [], workspaces)).toBeNull()
  })
})
