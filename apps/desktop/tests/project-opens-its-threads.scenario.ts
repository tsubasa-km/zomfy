import { expect, test } from 'bun:test'
import './baseline/browser-globals'
import type { SessionInfo } from '@zomfy/protocol'

// docs/specs/project-opens-its-threads.md in the window's layout: a pane opening a project takes its threads as
// tabs, the most recent or the thread that opened it in front. Run by project-opens-its-threads.test.ts.
// What the navigation's imports touch at load beyond browser-globals: no DOM is drawn.
const g = globalThis as Record<string, unknown>
const node = (): Record<string, unknown> => ({
  style: {},
  dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  setAttribute() {},
  removeAttribute() {},
  toggleAttribute() {},
  getAttribute: () => null,
  hasAttribute: () => false,
  appendChild() {},
  insertBefore() {},
  removeChild() {},
  addEventListener() {},
  removeEventListener() {},
  getBoundingClientRect: () => ({ x: 0, y: 0, width: 0, height: 0 })
})
g.open = () => null
g.HTMLElement ??= class {}
g.document ??= {
  documentElement: node(),
  body: node(),
  head: node(),
  createElement: node,
  createElementNS: node,
  createTextNode: node,
  getElementById: () => null,
  getElementsByTagName: () => [node()],
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
  removeEventListener() {},
  activeElement: null,
  hasFocus: () => true,
  visibilityState: 'visible'
}
const threads = await import('../src/features/threads/model/threads-store')
const layout = await import('../src/features/layout')
const { WINDOW_TABS } = await import('../src/lib/window-role')
const { switchPaneProject, dropThreadOnPane, openThreadPane } = await import('../src/app/pane-projects')

const thread = (id: string, projectId: string, lastActivityAt: number) =>
  ({ id, title: id, status: 'idle', createdAt: 1, lastActivityAt, turnStartedAt: null, hostId: 'local', folderId: `w-${projectId}`, projectId }) as unknown as SessionInfo & {
    hostId: string
    folderId: string
  }
const ref = (projectId: string) => ({ hostId: 'local', projectId })
for (const [id, project, at] of [
  ['a', 'p1', 90], ['b', 'p1', 50], ['c', 'p1', 10],
  ['x', 'p2', 5],
  ['d', 'p3', 80], ['e', 'p3', 40], ['f', 'p3', 20],
  ['y', 'p4', 70], ['z', 'p4', 30],
  ['w', 'p5', 60], ['v', 'p5', 20]
] as const) threads.addThread(thread(id, project, at))
layout.showChat('x')
layout.storeReconciledLayout(WINDOW_TABS, layout.newWindowLayout(ref('p2'), ['x'], 'x'))
const first = layout.layoutFor(WINDOW_TABS).focusedGroupId
const pane = (id: string) => layout.layoutFor(WINDOW_TABS).groups[id]!

test("a pane switched to a project shows its threads, the most recent in front; the old tabs leave", () => {
  switchPaneProject(first, ref('p1'))
  expect(pane(first)).toMatchObject({ tabOrder: ['a', 'b', 'c'], activeTabId: 'a', project: ref('p1') })
  expect(layout.getTabLayoutState().open).toMatchObject({ a: true, b: true, c: true })
})

test('a closed thread comes back when the project is opened again', () => {
  layout.removeTabsFromLayout(WINDOW_TABS, ['b'])
  layout.hideChats(['b'])
  switchPaneProject(first, ref('p2'))
  expect(pane(first).tabOrder).toEqual(['x'])
  switchPaneProject(first, ref('p1'))
  expect(pane(first)).toMatchObject({ tabOrder: ['a', 'c', 'b'], activeTabId: 'a' })
  expect(layout.getTabLayoutState().open.b).toBe(true)
})

test("a thread dropped on a pane's edge opens its project in a new pane, itself in front", () => {
  dropThreadOnPane(first, 'e', { side: 'right', mode: 'auto' })
  const now = layout.layoutFor(WINDOW_TABS)
  expect(now.focusedGroupId).not.toBe(first)
  expect(pane(now.focusedGroupId)).toMatchObject({ tabOrder: ['d', 'e', 'f'], activeTabId: 'e', project: ref('p3') })
  expect(pane(first).tabOrder).toEqual(['a', 'c', 'b'])
})

test('a thread dropped on an empty pane opens its project there, itself in front', () => {
  layout.insertPane(WINDOW_TABS, first, 'left', 'auto', { project: null, tabIds: [], activeTabId: null })
  const empty = layout.layoutFor(WINDOW_TABS).focusedGroupId
  dropThreadOnPane(empty, 'z', null)
  expect(pane(empty)).toMatchObject({ tabOrder: ['y', 'z'], activeTabId: 'z', project: ref('p4') })
})

test('a thread clicked with no pane of its project open: the focused pane opens it, the thread in front', () => {
  const focused = layout.layoutFor(WINDOW_TABS).focusedGroupId
  openThreadPane('v')
  expect(pane(focused)).toMatchObject({ tabOrder: ['w', 'v'], activeTabId: 'v', project: ref('p5') })
  // A thread whose tab a pane already holds: no pane changes (its tab is focused where it is).
  openThreadPane('a')
  expect(pane(first).tabOrder).toEqual(['a', 'c', 'b'])
  expect(pane(focused)).toMatchObject({ tabOrder: ['w', 'v'], project: ref('p5') })
})
