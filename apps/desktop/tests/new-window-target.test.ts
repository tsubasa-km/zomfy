import { describe, expect, test } from 'bun:test'
import { newWindowForSidebarItem, newWindowForTab, paneWindowSeed } from '../src/lib/new-window-target'
import { join } from 'node:path'
import { insertPane, layoutFor, reconcileLayout, removeTabsFromLayout, storeReconciledLayout, takeTabFrom } from '../src/features/layout/model/tab-layout-store'
import { WINDOW_TABS } from '@/lib/window-role'
import { newWindowLayout } from '../src/features/layout/model/layout-groups'
import { leafGroupIds } from '../src/features/layout/model/layout-tree'
import { adoptsNewTabs } from '../src/stores/pane-windows-store'
import { windowHolds } from '../src/lib/window-holds'
import type { ProjectRef } from '@/features/projects'
import { releasedOutside } from '../src/lib/pointer-drag'
import type { ThreadRecord } from '@/features/threads'
// The daemon states each thread's project: its folder's (C1).
const projectOfFolder = (folderId: string) => ({ 'w-main': 'p1', 'w-feat': 'p1', 'w-empty': 'p2' } as Record<string, string>)[folderId] ?? null
const session = (id: string, folderId: string, extra: Partial<ThreadRecord> = {}): ThreadRecord =>
  ({ id, folderId, projectId: projectOfFolder(folderId), hostId: 'local', title: id, status: 'idle', createdAt: 1, updatedAt: 1, ...extra }) as unknown as ThreadRecord

const folders = [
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
    expect(newWindowForTab({ tabId: 's1', kind: 'chat' }, () => 'w-feat')).toEqual({ folderId: 'w-feat', sessionId: 's1' })
  })

  test('a terminal or file tab opens its workspace', () => {
    expect(newWindowForTab({ tabId: 't1', kind: 'terminal' }, () => 'w-main')).toEqual({ folderId: 'w-main' })
  })

  test('the New thread tab belongs to no workspace and opens nothing', () => {
    expect(newWindowForTab({ tabId: 'start', kind: 'start' }, () => null)).toBeNull()
  })

  test('a thread row opens its workspace with the thread in front', () => {
    const sessions = [session('s1', 'w-feat')]
    const item = { kind: 'workspace' as const, id: 'w-feat', hostId: 'local', sessionId: 's1' }
    expect(newWindowForSidebarItem(item, sessions, folders)).toEqual({ folderId: 'w-feat', sessionId: 's1' })
  })

  test('a side chat row opens the chat it came from', () => {
    const sessions = [session('main', 'w-main'), session('side', 'w-main', { sideOf: 'main' })]
    const item = { kind: 'workspace' as const, id: 'w-main', hostId: 'local', sessionId: 'side' }
    expect(newWindowForSidebarItem(item, sessions, folders)).toEqual({ folderId: 'w-main', sessionId: 'main' })
  })

  test("a project card opens the project's latest thread", () => {
    const sessions = [session('old', 'w-main', { lastActivityAt: 1 }), session('new', 'w-feat', { lastActivityAt: 5 })]
    const item = { kind: 'project' as const, id: 'p1', hostId: 'local' }
    expect(newWindowForSidebarItem(item, sessions, folders)).toEqual({ folderId: 'w-feat', sessionId: 'new' })
  })

  test('a project with no thread opens its main checkout', () => {
    const item = { kind: 'project' as const, id: 'p2', hostId: 'local' }
    expect(newWindowForSidebarItem(item, [], folders)).toEqual({ folderId: 'w-empty' })
  })

  test('an unknown workspace opens nothing', () => {
    const item = { kind: 'workspace' as const, id: 'gone', hostId: 'local' }
    expect(newWindowForSidebarItem(item, [], folders)).toBeNull()
  })
})

const ref = (projectId: string): ProjectRef => ({ hostId: 'local', projectId })
const projectOf = (folderId: string) => (folderId === 'w-empty' ? ref('p2') : folderId.startsWith('w-') ? ref('p1') : null)

describe('what a pane window opens with (docs/specs/open-in-new-window.md)', () => {
  test("a tab: one pane of its folder's project with the tab in front", () => {
    expect(paneWindowSeed({ folderId: 'w-feat' }, projectOf, 't1')).toEqual({ project: ref('p1'), tabIds: ['t1'], activeTabId: 't1' })
  })

  test("a thread row: the thread's project with the thread", () => {
    expect(paneWindowSeed({ folderId: 'w-main', sessionId: 's1' }, projectOf)).toEqual({ project: ref('p1'), tabIds: ['s1'], activeTabId: 's1' })
  })

  test('a project card: the tabs its project remembers, its last front tab in front', () => {
    const remembered = { tabOrder: ['a', 'b'], activeTabId: 'a' }
    expect(paneWindowSeed({ folderId: 'w-main', sessionId: 'new' }, projectOf, undefined, remembered)).toEqual({ project: ref('p1'), tabIds: ['a', 'b'], activeTabId: 'a' })
  })

  test('a project with neither remembered tabs nor a thread: an empty pane of it', () => {
    expect(paneWindowSeed({ folderId: 'w-empty' }, projectOf)).toEqual({ project: ref('p2'), tabIds: [], activeTabId: null })
  })

  test("the window's first layout is one pane of the project, the front tab active", () => {
    const layout = newWindowLayout(ref('p1'), ['a', 'b'], 'a')
    const [only] = leafGroupIds(layout.root)
    expect(leafGroupIds(layout.root)).toHaveLength(1)
    expect(layout.groups[only!]).toMatchObject({ tabOrder: ['a', 'b'], activeTabId: 'a', project: ref('p1') })
    expect(layout.focusedGroupId).toBe(only!)
  })
})

describe('closing a pane window', () => {
  // In a process of its own: the scenario makes this window a pane window, which bun would keep for every file.
  test("closes its tabs: an unsaved file stops the close, and none goes to the main window", async () => {
    const child = Bun.spawn([process.execPath, 'test', './tests/pane-window-close.scenario.ts'], {
      cwd: join(import.meta.dir, '..'),
      stdout: 'pipe',
      stderr: 'pipe',
      windowsHide: true
    })
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    if (exit !== 0) console.error(out + err)
    expect(exit).toBe(0)
    expect(err).toMatch(/\b3 pass\b/)
  }, 60_000)
})

describe('which window takes a new tab no window holds (decided 2026-12-06)', () => {
  const main = WINDOW_TABS
  test('the focused window does', () => {
    const state = { windows: ['pane-a'], focused: 'pane-a' }
    expect(adoptsNewTabs(state, 'pane-a', main)).toBe(true)
    expect(adoptsNewTabs(state, main, main)).toBe(false)
  })

  test('with no window focused, or a focused window that is gone, the main window does', () => {
    expect(adoptsNewTabs({ windows: ['pane-a'], focused: null }, main, main)).toBe(true)
    expect(adoptsNewTabs({ windows: ['pane-a'], focused: null }, 'pane-a', main)).toBe(false)
    expect(adoptsNewTabs({ windows: [], focused: 'pane-a' }, main, main)).toBe(true)
  })
})

describe('which window holds a tab', () => {
  const layouts = {
    [WINDOW_TABS]: newWindowLayout(null, ['a', 'both'], 'a'),
    'pane-x': newWindowLayout(null, ['b', 'both'], 'b'),
    'w-main': newWindowLayout(null, ['old-way'], 'old-way')
  }
  test("a tab placed in a window's layout is that window's; a pane window's wins over the main one's", () => {
    expect(['a', 'b', 'both'].map((id) => windowHolds(WINDOW_TABS, layouts, false, null)({ id }))).toEqual([true, false, false])
    expect(['a', 'b', 'both'].map((id) => windowHolds('pane-x', layouts, false, null)({ id }))).toEqual([false, true, true])
  })

  test('a tab no window holds, a New thread tab too, goes to the window that takes new tabs', () => {
    expect(windowHolds('pane-x', layouts, true, null)({ id: 'new' })).toBe(true)
    expect(windowHolds(WINDOW_TABS, layouts, false, null)({ id: 'new' })).toBe(false)
    expect(windowHolds('pane-x', layouts, true, null)({ id: 'start:x' })).toBe(true)
    expect(windowHolds(WINDOW_TABS, layouts, false, null)({ id: 'start:x' })).toBe(false)
  })

  test("the floating panel's tabs are never taken in by the window that takes new tabs", () => {
    // The floating panel keeps its tabs in a layout keyed by its folder; a pane window just opened (focused,
    // so it takes new tabs) must not pull them in.
    const withFloating = { ...layouts, 'w-float': newWindowLayout(null, ['float-term'], 'float-term') }
    expect(windowHolds('pane-x', withFloating, true, 'w-float')({ id: 'float-term', folderId: 'w-float' })).toBe(false)
    expect(windowHolds('pane-x', withFloating, true, 'w-float')({ id: 'float-new', folderId: 'w-float' })).toBe(false)
    // Other folders' new tabs still go to it, and a floating folder's tab placed in it stays its.
    expect(windowHolds('pane-x', withFloating, true, 'w-float')({ id: 'new', folderId: 'w-main' })).toBe(true)
    const placed = { ...withFloating, 'pane-x': newWindowLayout(null, ['b', 'float-moved'], 'b') }
    expect(windowHolds('pane-x', placed, true, 'w-float')({ id: 'float-moved', folderId: 'w-float' })).toBe(true)
  })
})

describe('a tab or a pane dropped on another window (docs/specs/open-in-new-window.md, "Moving between windows")', () => {
  const panes = (key: string) => {
    const l = layoutFor(key)
    return leafGroupIds(l.root).map((id) => l.groups[id]!)
  }

  test('a tab leaves the window it came from and lands where it was released, in one save', () => {
    storeReconciledLayout('pane-from', newWindowLayout(ref('p1'), ['a', 'b'], 'a'))
    storeReconciledLayout('pane-to', newWindowLayout(ref('p2'), ['c', 'd'], 'c'))
    const [target] = leafGroupIds(layoutFor('pane-to').root)
    takeTabFrom('pane-from', 'pane-to', 'a', target!, 1)
    expect(panes('pane-from').map((g) => g.tabOrder)).toEqual([['b']])
    expect(panes('pane-to')[0]).toMatchObject({ tabOrder: ['c', 'a', 'd'], activeTabId: 'a' })
  })

  test("a pane's header becomes a split at the edge it was released on, its tabs leaving the other window", () => {
    storeReconciledLayout('pane-from', newWindowLayout(ref('p1'), ['a', 'b'], 'b'))
    storeReconciledLayout('pane-to', newWindowLayout(ref('p2'), ['c'], 'c'))
    const [target] = leafGroupIds(layoutFor('pane-to').root)
    insertPane('pane-to', target!, 'left', 'half', { project: ref('p1'), tabIds: ['a', 'b'], activeTabId: 'b' }, 'pane-from')
    const to = panes('pane-to')
    expect(to.map((g) => g.tabOrder)).toEqual([['a', 'b'], ['c']])
    expect(to[0]).toMatchObject({ project: ref('p1'), activeTabId: 'b' })
    expect(layoutFor('pane-to').focusedGroupId).toBe(to[0]!.id)
    expect(panes('pane-from').flatMap((g) => g.tabOrder)).toEqual([])
  })

  test('Split right with nothing remembered keeps a new, empty pane of the project', () => {
    storeReconciledLayout('pane-split', newWindowLayout(ref('p1'), ['a'], 'a'))
    const [target] = leafGroupIds(layoutFor('pane-split').root)
    insertPane('pane-split', target!, 'right', 'auto', { project: ref('p1'), tabIds: [], activeTabId: null })
    expect(panes('pane-split').map((g) => [g.tabOrder, g.project])).toEqual([[['a'], ref('p1')], [[], ref('p1')]])
  })
})

describe('a pane made empty on purpose', () => {
  test('stays when other tabs go, by a close or by a reload that drops gone tabs; a pane a change empties closes', () => {
    storeReconciledLayout('pane-keep', newWindowLayout(ref('p1'), ['a', 'b'], 'a'))
    const [left] = leafGroupIds(layoutFor('pane-keep').root)
    insertPane('pane-keep', left!, 'right', 'auto', { project: ref('p1'), tabIds: [], activeTabId: null })
    const panes = () => leafGroupIds(layoutFor('pane-keep').root).map((id) => layoutFor('pane-keep').groups[id]!.tabOrder)
    removeTabsFromLayout('pane-keep', ['b'])
    expect(panes()).toEqual([['a'], []])
    const reloaded = reconcileLayout(layoutFor('pane-keep'), [], undefined, true)
    expect(leafGroupIds(reloaded.root)).toHaveLength(1)
    expect(reloaded.groups[leafGroupIds(reloaded.root)[0]!]!.tabOrder).toEqual([])
    const kept = reconcileLayout(layoutFor('pane-keep'), ['a'], undefined, true)
    expect(leafGroupIds(kept.root).map((id) => kept.groups[id]!.tabOrder)).toEqual([['a'], []])
  })
})
