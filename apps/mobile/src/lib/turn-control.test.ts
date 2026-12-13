import { describe, expect, test } from 'bun:test'
import { afterReport, afterSettled, composerActions, followUpsAfter, givenBack, isStopping, shownStatus, STOP_RETRY_MS } from './turn-control'

describe('Stop and Send that tell the truth', () => {
  test('a prompt just sent shows working until the host reports the turn', () => {
    expect(shownStatus('idle', { pendingSince: 1 })).toBe('working')
    expect(shownStatus('needs-you', { pendingSince: 1 })).toBe('needs-you')
    expect(shownStatus('idle', undefined)).toBe('idle')
    // A stale idle report keeps it; the host reporting the turn ends it.
    expect(afterReport({ pendingSince: 1 }, 'idle')).toEqual({ pendingSince: 1 })
    expect(afterReport({ pendingSince: 1 }, 'working')).toBeUndefined()
    // The request settled: only a Stop still pressed is left.
    expect(afterSettled({ pendingSince: 1 })).toBeUndefined()
    expect(afterSettled({ pendingSince: 1, stoppingUntil: 9 })).toEqual({ stoppingUntil: 9 })
  })

  test('Stop says Stopping until the turn ends, and offers Stop again after 12 s', () => {
    const local = { stoppingUntil: 1000 + STOP_RETRY_MS }
    expect(isStopping(local, 1000)).toBe(true)
    expect(isStopping(local, 1000 + STOP_RETRY_MS)).toBe(false)
    expect(afterReport(local, 'working')).toEqual(local)
    expect(afterReport(local, 'idle')).toBeUndefined()
  })

  test('Stop takes Send’s place while a turn is on; with text, the send button queues', () => {
    expect(composerActions({ busy: true, stopping: false, hasText: false, connected: true })).toEqual({ stop: 'stop', send: null })
    expect(composerActions({ busy: true, stopping: true, hasText: true, connected: true })).toEqual({ stop: 'stopping', send: 'queue' })
    expect(composerActions({ busy: false, stopping: false, hasText: true, connected: true })).toEqual({ stop: null, send: 'send' })
    expect(composerActions({ busy: false, stopping: false, hasText: true, connected: false })).toEqual({ stop: null, send: 'queue' })
  })

  test('follow-ups go out when a turn ends by itself, and back to the composer when it failed or was stopped', () => {
    expect(followUpsAfter('working', 'idle', false)).toBe('send')
    expect(followUpsAfter('needs-you', 'idle', false)).toBe('send')
    expect(followUpsAfter('working', 'error', false)).toBe('give-back')
    expect(followUpsAfter('working', 'idle', true)).toBe('give-back')
    expect(followUpsAfter('working', 'needs-you', false)).toBeNull()
    expect(followUpsAfter('idle', 'idle', false)).toBeNull()
    expect(givenBack(['one', 'two'], 'typing')).toBe('one\n\ntwo\n\ntyping')
    expect(givenBack(['one'], '  ')).toBe('one')
  })
})
