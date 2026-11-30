import { describe, expect, test } from 'bun:test'
import { keptChatIds, mountedTabs } from '../src/components/tab-layout/keep-mounted-tabs.ts'
import type { WorkspaceTab } from '../src/components/tab-layout/workspace-tab-model.ts'
import { STICK_DISTANCE_PX, stickAfterScroll } from '../src/components/native-chat/stick-to-bottom.ts'

const chat = (id: string) => ({ id, kind: 'chat' }) as unknown as WorkspaceTab
const terminal = (id: string) => ({ id, kind: 'terminal' }) as unknown as WorkspaceTab
const start = (id: string) => ({ id, kind: 'start' }) as unknown as WorkspaceTab

describe('the chats a pane keeps mounted', () => {
  const tabs = [chat('a'), chat('b'), chat('c'), terminal('t'), start('n')]

  test('the chat in front goes to the head, the others keep their order', () => {
    expect(keptChatIds([], 'a', tabs)).toEqual(['a'])
    expect(keptChatIds(['a'], 'b', tabs)).toEqual(['b', 'a'])
    expect(keptChatIds(['b', 'a'], 'a', tabs)).toEqual(['a', 'b'])
  })

  test('the same list comes back when nothing changed, so React state settles', () => {
    const kept = ['a', 'b']
    expect(keptChatIds(kept, 'a', tabs)).toBe(kept)
  })

  test('a terminal or the New thread tab in front leaves the chats behind it kept', () => {
    const kept = ['b', 'a']
    expect(keptChatIds(kept, 't', tabs)).toBe(kept)
    expect(keptChatIds(kept, 'n', tabs)).toBe(kept)
  })

  test('a closed tab drops out', () => {
    expect(keptChatIds(['b', 'a'], 'a', [chat('a'), chat('c')])).toEqual(['a'])
  })

  test('at most the limit, the least recently shown going first', () => {
    expect(keptChatIds(['c', 'b'], 'a', tabs, 2)).toEqual(['a', 'c'])
  })

  test('the bodies keep one order whichever is in front', () => {
    const ids = (front: string) => mountedTabs(tabs, front, ['c', 'a']).map((tab) => tab.id)
    expect(ids('a')).toEqual(['a', 'c'])
    expect(ids('t')).toEqual(['a', 'c', 't'])
    expect(ids('c')).toEqual(['a', 'c'])
  })
})

describe('a transcript following its latest output', () => {
  const at = (scrollTop: number, scrollHeight = 5000, clientHeight = 800) => ({ scrollTop, scrollHeight, clientHeight })

  test('near the bottom it follows', () => {
    expect(stickAfterScroll(false, 0, at(4200))).toBe(true)
    expect(stickAfterScroll(false, 0, at(4200 - STICK_DISTANCE_PX + 1))).toBe(true)
  })

  test('scrolling up away from the bottom lets go', () => {
    expect(stickAfterScroll(true, 4200, at(3000))).toBe(false)
  })

  test('output growing under it does not let go: the position did not move up', () => {
    // Held at the bottom (4200 of 5000), then 600px more arrived before the scroll event.
    expect(stickAfterScroll(true, 4200, at(4200, 5600))).toBe(true)
  })

  test('scrolling down short of the bottom keeps a transcript that was let go where it is', () => {
    expect(stickAfterScroll(false, 1000, at(2000))).toBe(false)
  })

  test('a transcript out of sight keeps what it had', () => {
    expect(stickAfterScroll(true, 4200, at(0, 0, 0))).toBe(true)
    expect(stickAfterScroll(false, 4200, at(0, 0, 0))).toBe(false)
  })
})
