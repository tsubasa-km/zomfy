import { describe, expect, test } from 'bun:test'
import { createTranslator } from './i18n'
import { applyUpdate, type TranscriptItem } from './transcript'
import { clock, countdown, latestTurnEnd, limitText, limitView, resumeValue } from './usage-limit'

const en = createTranslator('en')
const ja = createTranslator('ja')
const NOW = new Date(2026, 11, 14, 15, 0, 0).getTime()
const HOUR = 3_600_000

const limited = (resetsAt: number | null): TranscriptItem[] =>
  applyUpdate([{ kind: 'user', id: 'u', text: 'Go on' }], {
    sessionUpdate: 'notice',
    severity: 'error',
    title: "You've hit your limit",
    _meta: { 'harness/turnEnd': { reason: 'usage-limit', resetsAt } }
  } as never)

describe('a usage-limited chat on the phone', () => {
  test("the notice keeps the turn's end; only the notices at the end of the chat count", () => {
    const items = limited(NOW + HOUR)
    expect(latestTurnEnd(items)).toEqual({ reason: 'usage-limit', resetsAt: NOW + HOUR })
    expect(latestTurnEnd([...items, { kind: 'agent', id: 'a', text: 'Done' }])).toBeNull()
    expect(latestTurnEnd([{ kind: 'notice', id: 'n', title: 'Boom', severity: 'error' }])).toBeNull()
  })

  test('the line: the daemon will resume it, or when the limit resets, or that nobody said', () => {
    const idle = { status: 'error' as const, autoResume: null }
    expect(limitView({ ...idle, status: 'working' }, limited(NOW + HOUR), NOW)).toBeNull()
    expect(limitView(idle, [], NOW)).toBeNull()
    expect(limitView(idle, limited(NOW + HOUR), NOW)?.status).toEqual({ kind: 'resets-at', at: NOW + HOUR, ms: HOUR })
    expect(limitView(idle, limited(NOW - 1), NOW)?.status).toEqual({ kind: 'reset-passed' })
    expect(limitView(idle, limited(null), NOW)?.status).toEqual({ kind: 'reset-unknown' })
    const scheduled = { ...idle, autoResume: { fireAt: NOW + 2 * HOUR + 5 * 60_000, resetKnown: true, attempt: 0 } }
    const view = limitView(scheduled, limited(NOW + 2 * HOUR), NOW)!
    expect(view.resetsAt).toBe(NOW + 2 * HOUR)
    expect(limitText(view.status, 'Claude', en, NOW)).toBe('Resuming automatically in 2h 05m')
    expect(limitText(view.status, 'Claude', ja, NOW)).toBe('2時間 05分 後に自動で再開します')
    // Scheduled with nothing in the transcript (it has not loaded, or scrolled away): still shown.
    expect(limitView(scheduled, [], NOW)?.status.kind).toBe('resuming-in')
    expect(limitView({ ...idle, autoResume: { fireAt: NOW - 1, resetKnown: true, attempt: 0 } }, [], NOW)?.status).toEqual({ kind: 'resuming' })
    expect(limitText({ kind: 'reset-unknown' }, 'Codex', en, NOW)).toBe('Codex did not say when the limit resets')
  })

  test('countdowns and times as the desktop writes them', () => {
    expect(countdown(65_000, en)).toBe('1:05')
    expect(countdown(HOUR + 60_000, en)).toBe('1h 01m')
    expect(countdown(27 * HOUR, en)).toBe('1d 3h')
    expect(clock(NOW + HOUR, NOW)).not.toContain('/')
    expect(clock(NOW + 24 * HOUR, NOW)).toContain(clock(NOW + 24 * HOUR, NOW + 24 * HOUR))
  })

  test("a row's time: when the daemon resumes it, '~' when it is only trying again", () => {
    expect(resumeValue({ autoResume: null })).toBeNull()
    expect(resumeValue({ autoResume: { fireAt: NOW + HOUR, resetKnown: true, attempt: 0 } }, NOW)).toBe(clock(NOW + HOUR, NOW))
    expect(resumeValue({ autoResume: { fireAt: NOW + HOUR, resetKnown: false, attempt: 1 } }, NOW)).toBe(`~${clock(NOW + HOUR, NOW)}`)
  })
})
