import { beforeEach, expect, test } from 'bun:test'
import './baseline/browser-globals'
import type { SessionInfo } from '@zomfy/protocol'

// The Master's page (docs/specs/master/desktop.md#the-master-page): every Master chat shows there, never as a
// tab, and a thread opened while a page covers the tabs leaves the page for it.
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
const { getAppOverlays, openSettings, setMasterPage, setSkillsPageOpen } = await import('../src/stores/app-overlay-store')
const { closePagesBesideSidebar, pageOverTabs } = await import('../src/lib/app-pages')
const { setAutomationsPageOpen } = await import('../src/stores/automation-store')
const { getState } = await import('../src/session-store')
const { previewSession, selectFolder, selectSession } = await import('../src/app/thread-navigation')

const thread = (id: string, over: Partial<SessionInfo> = {}) =>
  ({ id, title: id, status: 'idle', createdAt: 1, turnStartedAt: null, hostId: 'local', folderId: 'w1', projectId: 'p1', ...over }) as unknown as SessionInfo & {
    hostId: string
    folderId: string
  }
threads.addThread(thread('s1'))
threads.addThread(thread('talk', { folderId: 'home', projectId: null, origin: 'master' }))
threads.addThread(thread('earlier', { folderId: 'home', projectId: null, origin: 'master' }))
threads.addThread(thread('helper', { origin: 'master', parentId: 'talk' }))
const front = () => getState().frontTabByKey[WINDOW_TABS]
const page = () => getAppOverlays().master
const open = () => Object.keys(layout.getTabLayoutState().open).sort()

beforeEach(() => closePagesBesideSidebar())

test('a Master chat shows on the page however it is opened, and takes no tab', () => {
  selectSession('s1')
  selectSession('talk')
  expect(page()).toBe('talk')
  previewSession('earlier')
  expect(page()).toBe('earlier')
  expect(open()).toEqual(['s1'])
  expect(front()).toBe('s1')
})

test('it leaves Settings, where Back to the conversation may be asked for', () => {
  openSettings('master')
  selectSession('talk')
  expect(getAppOverlays().settings.open).toBe(false)
})

test('a thread leaves the page for its tab, also when that tab was in front under it', () => {
  selectSession('s1')
  selectSession('talk')
  selectSession('s1')
  expect(page()).toBeNull()
  expect(front()).toBe('s1')
})

test('a helper the Master started is an ordinary thread', () => {
  selectSession('talk')
  selectSession('helper')
  expect(page()).toBeNull()
  expect(front()).toBe('helper')
})

test("the Master's home folder has no chat of its own to bring to the front", () => {
  selectFolder('home')
  expect(open()).not.toContain('talk')
  expect(page()).toBeNull()
})

test('the tabs are covered while any page beside the sidebar is open', () => {
  expect(pageOverTabs()).toBe(false)
  for (const show of [() => setMasterPage('talk'), () => setSkillsPageOpen(true), () => setAutomationsPageOpen(true)]) {
    show()
    expect(pageOverTabs()).toBe(true)
    closePagesBesideSidebar()
    expect(pageOverTabs()).toBe(false)
  }
})
