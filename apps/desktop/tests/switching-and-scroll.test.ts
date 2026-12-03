import { describe, expect, test } from 'bun:test'
import { keptChatIds, mountedTabs } from '../src/components/tab-layout/keep-mounted-tabs.ts'
import type { WorkspaceTab } from '../src/components/tab-layout/workspace-tab-model.ts'
import { STICK_DISTANCE_PX, letsGoOfBottom, stickAfterScroll } from '../src/components/native-chat/stick-to-bottom.ts'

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

  test('back at the bottom it follows again', () => {
    expect(stickAfterScroll(false, 3000, at(4200))).toBe(true)
    expect(stickAfterScroll(false, 3000, at(4200 - STICK_DISTANCE_PX))).toBe(true)
  })

  test('short of the bottom it does not follow again, however near', () => {
    expect(stickAfterScroll(false, 3000, at(4200 - 30))).toBe(false)
  })

  test('a short move up lets go, even well within the old 80 px band', () => {
    expect(stickAfterScroll(true, 4200, at(4170))).toBe(false)
  })

  test('a move up that keeps nudging does not follow again on the way', () => {
    // Touchpad steps of 2 px: each is a move up, none rejoins.
    expect(stickAfterScroll(false, 4200, at(4198))).toBe(false)
    expect(stickAfterScroll(false, 4198, at(4196))).toBe(false)
  })

  test('content shrinking under a transcript held at the bottom keeps it there', () => {
    // 5000 -> 4800 tall: the browser clamps the position from 4200 to 4000, still at the bottom.
    expect(stickAfterScroll(true, 4200, at(4000, 4800))).toBe(true)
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

describe('what the person does lets go before the scroll lands', () => {
  test('wheel or touchpad up lets go, down does not', () => {
    expect(letsGoOfBottom({ kind: 'wheel', deltaY: -3 })).toBe(true)
    expect(letsGoOfBottom({ kind: 'wheel', deltaY: 40 })).toBe(false)
  })

  test('keys that move up let go', () => {
    for (const key of ['ArrowUp', 'PageUp', 'Home']) expect(letsGoOfBottom({ kind: 'key', key, shiftKey: false })).toBe(true)
    expect(letsGoOfBottom({ kind: 'key', key: ' ', shiftKey: true })).toBe(true)
    expect(letsGoOfBottom({ kind: 'key', key: ' ', shiftKey: false })).toBe(false)
    expect(letsGoOfBottom({ kind: 'key', key: 'End', shiftKey: false })).toBe(false)
  })

  test('a press on the scrollbar lets go; reaching the bottom again follows', () => {
    expect(letsGoOfBottom({ kind: 'scrollbar' })).toBe(true)
  })

  test('a finger pulling the content down lets go', () => {
    expect(letsGoOfBottom({ kind: 'touch', dy: 12 })).toBe(true)
    expect(letsGoOfBottom({ kind: 'touch', dy: -12 })).toBe(false)
  })
})
