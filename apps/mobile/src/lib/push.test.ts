import { describe, expect, test } from 'bun:test'
import { aboutChat, DEFAULT_PUSH_KINDS, OPTIONAL_PUSH_KINDS, parsePushKinds, registration, replacedByNewer, routeOfPush, toggleKind } from './push'

describe('push on the phone', () => {
  test('approvals and questions are not the person’s to turn off; the rest start on', () => {
    expect(OPTIONAL_PUSH_KINDS).toEqual(['finished', 'failed', 'usage-limit', 'master'])
    expect(parsePushKinds(null)).toEqual([...DEFAULT_PUSH_KINDS])
    expect(parsePushKinds('["failed","approval","loud"]')).toEqual(['failed'])
    expect(parsePushKinds('not json')).toEqual([...DEFAULT_PUSH_KINDS])
    expect(toggleKind(['failed'], 'finished')).toEqual(['failed', 'finished'])
    expect(toggleKind(['failed', 'finished'], 'failed')).toEqual(['finished'])
  })

  test('a host is told again only when the token or the kinds changed', () => {
    const a = registration('ExponentPushToken[x]', ['failed', 'finished'])
    expect(a.params).toEqual({ token: 'ExponentPushToken[x]', kinds: ['failed', 'finished'] })
    expect(registration('ExponentPushToken[x]', ['finished', 'failed']).key).toBe(a.key)
    expect(registration(null, ['finished', 'failed']).key).not.toBe(a.key)
  })

  test('a tapped notification opens its chat, only on a paired host', () => {
    expect(routeOfPush({ hostId: 'h1', sessionId: 's1', kind: 'approval' }, ['h1'])).toEqual({ hostId: 'h1', sessionId: 's1' })
    expect(routeOfPush({ hostId: 'h2', sessionId: 's1' }, ['h1'])).toBeNull()
    expect(routeOfPush({ hostId: 'h1' }, ['h1'])).toBeNull()
    expect(routeOfPush(null, ['h1'])).toBeNull()
  })

  test('a newer notification of a chat replaces the older; opening the chat clears its own', () => {
    const shown = [
      { id: 'old', date: 1, data: { tag: 'h1/s1', hostId: 'h1', sessionId: 's1' } },
      { id: 'new', date: 2, data: { tag: 'h1/s1', hostId: 'h1', sessionId: 's1' } },
      { id: 'other', date: 3, data: { tag: 'h1/s2', hostId: 'h1', sessionId: 's2' } }
    ]
    expect(replacedByNewer(shown, 'h1/s1')).toEqual(['old'])
    expect(aboutChat(shown, 'h1', 's1')).toEqual(['old', 'new'])
  })
})
