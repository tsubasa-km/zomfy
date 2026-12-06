import { expect, test } from 'bun:test'
import { frontTabIdOf, frontTabOf } from '../src/lib/front-tab-of.ts'

// The window's front tab (plan leaf A4): the window's own front tab, kept under its layout key, and the
// folder that tab is in; no front workspace of the window.

const folders: Record<string, string> = { s1: 'w1', t3: 'w3' }
const folderOf = (id: string) => folders[id] ?? null

test("the window's front tab is the one kept under its key", () => {
  const front = { w1: 's1', w3: 't3', window: 't3', 'pane-x': 's1' }
  expect(frontTabIdOf(front, 'window')).toBe('t3')
  expect(frontTabIdOf(front, 'pane-x')).toBe('s1')
})

test('a tab of a folder in front: that tab and its folder', () => {
  expect(frontTabOf('s1', folderOf)).toEqual({ tabId: 's1', folderId: 'w1' })
})

test('the New thread tab in front: no folder', () => {
  expect(frontTabOf('start:x', folderOf)).toEqual({ tabId: 'start:x', folderId: null })
})

test('no tab in front at all (none kept, or cleared): nothing', () => {
  expect(frontTabIdOf({}, 'window')).toBeNull()
  expect(frontTabIdOf({ window: '' }, 'window')).toBeNull()
  expect(frontTabOf(null, folderOf)).toEqual({ tabId: null, folderId: null })
})
