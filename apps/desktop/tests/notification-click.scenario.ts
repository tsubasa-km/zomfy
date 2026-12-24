import { beforeEach, expect, mock, test } from 'bun:test'
import './baseline/browser-globals'
import type { SessionInfo } from '@zomfy/protocol'

// A click on a desktop notification (docs/specs/notification-click.md), with the windows and the plugin faked.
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
const calls: string[] = []
const windowOf = (label: string) => ({
  label,
  unminimize: async () => void calls.push(`${label} unminimize`),
  show: async () => void calls.push(`${label} show`),
  setFocus: async () => void calls.push(`${label} focus`)
})
let clicked: (event: { actionId: string; notification: { extra?: Record<string, unknown> } | null }) => void = () => {}
const core = await import('@tauri-apps/api/core')
mock.module('@tauri-apps/api/core', () => ({ ...core, isTauri: () => true, invoke: async () => undefined }))
const events = await import('@tauri-apps/api/event')
mock.module('@tauri-apps/api/event', () => ({
  ...events,
  listen: async () => () => {},
  emitTo: async (label: string, _event: string, tab: string) => void calls.push(`${label} shows ${tab}`)
}))
const windows = await import('@tauri-apps/api/window')
mock.module('@tauri-apps/api/window', () => ({
  ...windows,
  getCurrentWindow: () => windowOf('main'),
  Window: class {
    static getByLabel = async (label: string) => windowOf(label)
  }
}))
const plugin = await import('@tauri-apps/plugin-notification')
mock.module('@tauri-apps/plugin-notification', () => ({ ...plugin, onAction: async (cb: typeof clicked) => void (clicked = cb) }))

const threads = await import('../src/features/threads/model/threads-store')
const layout = await import('../src/features/layout')
const { WINDOW_TABS } = await import('../src/lib/window-role')
const { getAppOverlays, openSettings } = await import('../src/stores/app-overlay-store')
const { getState } = await import('../src/session-store')
const { selectSession } = await import('../src/app/thread-navigation')
const { installNotificationClicks } = await import('../src/app/notification-click')

const thread = (id: string, over: Partial<SessionInfo> = {}) =>
  ({ id, title: id, status: 'idle', createdAt: 1, turnStartedAt: null, hostId: 'local', folderId: 'w1', projectId: 'p1', ...over }) as unknown as SessionInfo & {
    hostId: string
    folderId: string
  }
for (const id of ['s1', 's2', 'popped']) threads.addThread(thread(id))
threads.addThread(thread('talk', { folderId: 'home', projectId: null, origin: 'master' }))
const front = () => getState().frontTabByKey[WINDOW_TABS]
const forward = ['main unminimize', 'main show', 'main focus']
const click = async (extra?: Record<string, unknown>) => {
  clicked({ actionId: 'tap', notification: { extra } })
  await Bun.sleep(5)
}

installNotificationClicks()
beforeEach(() => {
  selectSession('s1')
  calls.length = 0
})

test("opens the notification's thread in the main window, over an open page too", async () => {
  openSettings()
  await click({ threadId: 's2' })
  expect(front()).toBe('s2')
  expect(getAppOverlays().settings.open).toBe(false)
  expect(calls).toEqual(forward)
})

test('opens a Master chat on its page', async () => {
  await click({ threadId: 'talk' })
  expect(getAppOverlays().master).toBe('talk')
  expect(calls).toEqual(forward)
})

test('a thread in a window of its own comes forward there, and the main window stays', async () => {
  layout.storeReconciledLayout('pane-1', layout.newWindowLayout({ hostId: 'local', projectId: 'p1' }, ['popped'], 'popped'))
  await click({ threadId: 'popped' })
  expect(calls).toEqual(['pane-1 shows popped', 'pane-1 unminimize', 'pane-1 show', 'pane-1 focus'])
  expect(front()).toBe('s1')
})

test('without a thread, or with one that is gone, only the app comes forward', async () => {
  for (const extra of [undefined, {}, { threadId: 'gone' }, { threadId: 7 }]) {
    calls.length = 0
    await click(extra)
    expect(calls).toEqual(forward)
    expect(front()).toBe('s1')
  }
})
