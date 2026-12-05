import { expect, test } from 'bun:test'
import { frontTabOf, placeForNewOf } from '../src/lib/front-tab-of.ts'

// The window's front tab and the place for something new (plan leaf A2), answered from the window's focus
// as session-store keeps it; each answers what its readers read from activeWorkspaceId today.

test('a tab of a folder in front: that tab and folder; something new goes there', () => {
  const focus = { activeWorkspaceId: 'w1', activeSessionByWorkspace: { w1: 's1', w3: 's3', window: 's1' } }
  expect(frontTabOf(focus)).toEqual({ tabId: 's1', folderId: 'w1' })
  expect(placeForNewOf(focus)).toBe('w1')
})

test('the New thread tab in front: the window own tab, no folder; nowhere by default', () => {
  const focus = { activeWorkspaceId: null, activeSessionByWorkspace: { w1: 's1', window: 'start' } }
  expect(frontTabOf(focus)).toEqual({ tabId: 'start', folderId: null })
  expect(placeForNewOf(focus)).toBeNull()
})

test('no tab in front at all: nothing', () => {
  expect(frontTabOf({ activeWorkspaceId: null, activeSessionByWorkspace: {} })).toEqual({ tabId: null, folderId: null })
})

test('a folder in front with no tab of its own remembered: its folder, no tab', () => {
  expect(frontTabOf({ activeWorkspaceId: 'w2', activeSessionByWorkspace: {} })).toEqual({ tabId: null, folderId: 'w2' })
})
