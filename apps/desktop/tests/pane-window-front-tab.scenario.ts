import { expect, mock, test } from 'bun:test'

// A pane window's own front tab follows every pick there (docs/specs/open-in-new-window.md): it is kept under
// the window's id, not the main window's key.
mock.module('@/lib/window-role', () => ({ WINDOW_ROLE: 'pane', WINDOW_ID: 'pane-x', WINDOW_TABS: 'window', FLOATING_TABS: 'floating' }))
const ss = await import('../src/session-store')

test("a tab its folder already had in front comes to the window's front again", () => {
  ss.selectTab('w1', 's1')
  ss.selectTab('w2', 's2')
  ss.selectTab('w1', 's1')
  expect(ss.getState().frontTabByKey['pane-x']).toBe('s1')
})

test('a New thread tab, and an empty pane, take the front', () => {
  ss.selectTab(null, 'start:1')
  expect(ss.getState().frontTabByKey['pane-x']).toBe('start:1')
  ss.selectTab(null, '')
  expect(ss.getState().frontTabByKey['pane-x']).toBe('')
})
