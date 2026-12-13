import { describe, expect, test } from 'bun:test'
import { afterScroll, startFollowing } from './follow-bottom'

describe('following the end of a chat', () => {
  test('a scroll up stops it; coming back near the end starts it again', () => {
    let state = startFollowing()
    state = afterScroll(state, 500, 0)
    expect(state.following).toBe(true)
    state = afterScroll(state, 300, 200)
    expect(state.following).toBe(false)
    state = afterScroll(state, 480, 20)
    expect(state.following).toBe(true)
  })

  test("the list's own events, landing short of the end, do not stop it", () => {
    let state = afterScroll(startFollowing(), 500, 0)
    // Content grew by 300; the jump to the end landed before layout settled.
    state = afterScroll(state, 600, 200)
    expect(state.following).toBe(true)
    // Content shrank (a turn's steps folded) and the offset was clamped while at the end.
    state = afterScroll(state, 400, 0)
    expect(state.following).toBe(true)
  })

  test('scrolled up, growth does not bring it back', () => {
    let state = afterScroll(afterScroll(startFollowing(), 500, 0), 100, 400)
    state = afterScroll(state, 100, 700)
    expect(state.following).toBe(false)
  })
})
