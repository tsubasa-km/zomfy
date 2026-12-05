import { describe, expect, test } from 'bun:test'
import type { ThreadRecord } from '@/features/threads'
import { cacheWarm, nextExpiry } from '../src/lib/glow-expiry.ts'
import { rowGlowWarm, rowGlows } from '../src/lib/chat-list.ts'
import { threadNeedsPerson } from '../src/lib/turn-phase.ts'
import { waitingGlowTarget } from '../src/components/native-chat/waiting-glow-target.ts'

// docs/specs/composer-waiting-glow.md, "The glow ends with the agent's prompt cache"

const ENDED = 1_000_000
const TTL = 5 * 60_000

const chat = (id: string, extra: Partial<ThreadRecord> = {}): ThreadRecord =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fields the rule reads.
  ({ id, title: id, status: 'idle', createdAt: 0, turnStartedAt: null, hostId: 'local', workspaceId: 'w', items: [], loaded: true, ...extra }) as ThreadRecord

describe('the glow ends with the prompt cache', () => {
  test('warm before the TTL passes, cold at and after it', () => {
    const s = { cacheWarmUntil: ENDED + TTL }
    expect(cacheWarm(s, ENDED)).toBe(true)
    expect(cacheWarm(s, ENDED + TTL - 1)).toBe(true)
    expect(cacheWarm(s, ENDED + TTL)).toBe(false)
    expect(cacheWarm(s, ENDED + TTL + 60_000)).toBe(false)
  })

  test('an older daemon (no field) or a working turn (null) never goes cold', () => {
    expect(cacheWarm({}, Number.MAX_SAFE_INTEGER)).toBe(true)
    expect(cacheWarm({ cacheWarmUntil: null }, Number.MAX_SAFE_INTEGER)).toBe(true)
  })

  test("a cold cache stops the glow but not the thread's state", () => {
    expect(threadNeedsPerson('your-turn', false, true)).toBe(true)
    expect(threadNeedsPerson('your-turn', false, false)).toBe(false)
    expect(threadNeedsPerson('needs-answer', true, false)).toBe(false)
    expect(threadNeedsPerson('your-turn', false)).toBe(true)
    expect(waitingGlowTarget('your-turn', false, [], true)).toEqual({ at: 'composer' })
    expect(waitingGlowTarget('your-turn', false, [], false)).toBeNull()
    expect(waitingGlowTarget('needs-answer', true, [], false)).toBeNull()
    expect(rowGlows('your-turn', 'idle', false)).toBe(false)
    expect(rowGlows('your-turn', 'idle', true)).toBe(true)
  })

  test("a row's warmth is the asking chat's: a helper's ask follows the helper's cache", () => {
    const parent = chat('p', { status: 'working', cacheWarmUntil: null })
    const helper = chat('h', { status: 'needs-you', cacheWarmUntil: ENDED + TTL })
    expect(rowGlowWarm(parent, [helper], ENDED + 1)).toBe(true)
    expect(rowGlowWarm(parent, [helper], ENDED + TTL)).toBe(false)
    const idle = chat('i', { cacheWarmUntil: ENDED + TTL })
    expect(rowGlowWarm(idle, [], ENDED + TTL - 1)).toBe(true)
    expect(rowGlowWarm(idle, [], ENDED + TTL)).toBe(false)
  })

  test('the views wake once, at the soonest expiry still ahead', () => {
    expect(nextExpiry([ENDED + TTL, null, undefined, ENDED + 60_000, ENDED - 1], ENDED)).toBe(ENDED + 60_000)
    expect(nextExpiry([ENDED - 1, null], ENDED)).toBeNull()
    expect(nextExpiry([], ENDED)).toBeNull()
  })
})
