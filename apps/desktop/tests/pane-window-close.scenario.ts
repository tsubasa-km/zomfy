import { expect, mock, test } from 'bun:test'
import './baseline/browser-globals'
import type { SessionInfo } from '@zomfy/protocol'

// Closing a pane window closes its tabs (docs/specs/open-in-new-window.md, "Moving between windows"): each as if
// the person closed it in its pane, an unsaved file asking first, and nothing moves to the main window.
mock.module('@/lib/window-role', () => ({ WINDOW_ROLE: 'pane', WINDOW_ID: 'pane-x', WINDOW_TABS: 'window', FLOATING_TABS: 'floating' }))
// What the tab model's imports touch at load beyond browser-globals: no DOM is drawn.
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
const ss = await import('../src/session-store')
const threads = await import('../src/features/threads/model/threads-store')
const layout = await import('../src/features/layout')
const { closeWindowTabs } = await import('../src/components/tab-layout/close-window-tabs')

const confirms: string[] = []
let answer = false
;(globalThis as { confirm?: (text: string) => boolean }).confirm = (text: string) => {
  confirms.push(text)
  return answer
}

threads.addThread({ id: 's1', title: 's1', status: 'idle', createdAt: 1, turnStartedAt: null, hostId: 'local', folderId: 'w1' } as unknown as SessionInfo & { hostId: string; folderId: string })
layout.showChat('s1')
ss.openEditorTab({ folderId: 'w1', kind: 'file', path: 'src/a.ts', staged: false })
const file = ss.getState().editorTabs.find((t) => t.path === 'src/a.ts')!.id
ss.writeEditorDirty(file, true)
const mainBefore = layout.newWindowLayout(null, ['m1'], 'm1')
layout.storeReconciledLayout('window', mainBefore)
layout.storeReconciledLayout('pane-x', layout.newWindowLayout(null, ['s1', file], 's1'))

test('an unsaved file the person keeps stops the close, and every tab stays', () => {
  answer = false
  expect(closeWindowTabs('pane-x')).toBe(false)
  expect(confirms.at(-1)).toContain('src/a.ts')
  expect(layout.tabsOfLayout('pane-x')).toEqual(['s1', file])
  expect(ss.getState().editorTabs.some((t) => t.id === file)).toBe(true)
  expect(layout.getTabLayoutState().open.s1).toBe(true)
})

test("discarding closes the window's tabs: none goes to the main window, and the thread stays", () => {
  answer = true
  expect(closeWindowTabs('pane-x')).toBe(true)
  expect(layout.getTabLayoutState().layouts['pane-x']).toBeUndefined()
  expect(layout.getTabLayoutState().layouts.window).toEqual(mainBefore)
  expect(ss.getState().editorTabs.some((t) => t.id === file)).toBe(false)
  expect(layout.getTabLayoutState().open.s1).toBeUndefined()
  expect(threads.getThreadsState().records.some((r) => r.id === 's1')).toBe(true)
})

test('a window with no tabs left closes without asking', () => {
  const asked = confirms.length
  expect(closeWindowTabs('pane-x')).toBe(true)
  expect(confirms.length).toBe(asked)
})
