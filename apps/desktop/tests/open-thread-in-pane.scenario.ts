import { expect, test } from 'bun:test'
import './baseline/browser-globals'
import type { SessionInfo } from '@zomfy/protocol'

// A thread picked in a pane's "+" (docs/specs/new-tab-menu-and-pins.md, "Opening a thread of the project"):
// one with no tab opens as the last tab of that pane; one with a tab comes to the front where it is.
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
const { openThreadInPane } = await import('../src/app/thread-navigation')

const thread = (id: string) =>
  ({ id, title: id, status: 'idle', createdAt: 1, turnStartedAt: null, hostId: 'local', folderId: 'w1', projectId: 'p1' }) as unknown as SessionInfo & {
    hostId: string
    folderId: string
  }
threads.addThread(thread('s1'))
threads.addThread(thread('s2'))
layout.showChat('s2')
const p1 = { hostId: 'local', projectId: 'p1' }
layout.storeReconciledLayout(WINDOW_TABS, layout.newWindowLayout(p1, ['t1'], 't1'))
const left = layout.layoutFor(WINDOW_TABS).focusedGroupId
layout.insertPane(WINDOW_TABS, left, 'right', 'auto', { project: p1, tabIds: ['s2'], activeTabId: 's2' })
const right = layout.layoutFor(WINDOW_TABS).focusedGroupId

test('a thread with no tab opens as the last tab of the pane whose "+" picked it, in front', () => {
  openThreadInPane(WINDOW_TABS, left, 's1')
  const now = layout.layoutFor(WINDOW_TABS)
  expect(now.groups[left]!.tabOrder).toEqual(['t1', 's1'])
  expect(now.groups[left]!.activeTabId).toBe('s1')
  expect(now.focusedGroupId).toBe(left)
  expect(layout.getTabLayoutState().open.s1).toBe(true)
})

test('a thread with a tab in another pane comes to the front there, and does not move', () => {
  openThreadInPane(WINDOW_TABS, left, 's2')
  const now = layout.layoutFor(WINDOW_TABS)
  expect(now.groups[left]!.tabOrder).toEqual(['t1', 's1'])
  expect(now.groups[right]!.tabOrder).toEqual(['s2'])
  expect(now.focusedGroupId).toBe(right)
})
