import { describe, expect, test } from 'bun:test'
import { createTranslator } from './i18n'
import { elapsedText, needsMarkSeen, phaseText, phaseValue, workingLine } from './turn-phase'

const NOW = 1_000_000_000_000
const base = { createdAt: NOW - 10_000, lastActivityAt: NOW - 1000 }

describe('the open chat', () => {
  test('tells the host it was seen only while an unseen Your turn waits', () => {
    expect(needsMarkSeen({ yourTurnSince: 5 })).toBe(true)
    expect(needsMarkSeen({ yourTurnSince: 5, seenAt: 4 })).toBe(true)
    expect(needsMarkSeen({ yourTurnSince: 5, seenAt: 5 })).toBe(false)
    expect(needsMarkSeen({ yourTurnSince: null })).toBe(false)
    expect(needsMarkSeen({})).toBe(false)
  })

  test('shows a running turn’s elapsed time, or what runs in the background', () => {
    expect(elapsedText(65_000)).toBe('1:05')
    expect(elapsedText(3_723_000)).toBe('1:02:03')
    expect(elapsedText(-5)).toBe('0:00')
    expect(workingLine({ ...base, status: 'working', turnStartedAt: NOW - 90_000 }, NOW)).toEqual({ kind: 'working', elapsed: '1:30' })
    expect(workingLine({ ...base, status: 'idle', turnStartedAt: null, background: { tasks: ['npm run build'], wakeUps: [] } }, NOW)).toEqual({
      kind: 'background',
      task: 'npm run build',
      wakesAt: null
    })
    expect(workingLine({ ...base, status: 'idle', turnStartedAt: null, yourTurnSince: NOW - 5 }, NOW)).toBeNull()
  })
})

describe('phaseText', () => {
  const ja = createTranslator('ja')
  const en = createTranslator('en')

  test('says whose turn it is in the desktop’s words', () => {
    expect(phaseText({ ...base, status: 'needs-you' }, ja, NOW)).toBe('回答待ち')
    expect(phaseText({ ...base, status: 'working', yourTurnSince: null }, ja, NOW)).toBe('作業中')
    expect(phaseText({ ...base, status: 'idle', yourTurnSince: NOW - 1000 }, en, NOW)).toBe('Your turn')
    expect(phaseText({ ...base, status: 'idle', yourTurnSince: NOW - 1000, background: { tasks: ['build'], wakeUps: [] } }, ja, NOW)).toBe(
      'バックグラウンドで作業中'
    )
  })

  test('a row shows only a wake-up time beside its mark', () => {
    const wake = { tasks: [], wakeUps: [{ id: 'w', at: NOW + 3_600_000, recurring: false, prompt: 'check' }] }
    expect(phaseValue({ ...base, status: 'idle', background: wake }, NOW)).toMatch(/\d/)
    expect(phaseValue({ ...base, status: 'idle', background: { tasks: ['build'], wakeUps: [] } }, NOW)).toBeNull()
    expect(phaseValue({ ...base, status: 'idle', yourTurnSince: NOW - 1000 }, NOW)).toBeNull()
  })

  test('a quiet thread says nothing', () => {
    expect(phaseText({ ...base, status: 'idle', yourTurnSince: null }, en, NOW)).toBeNull()
  })
})
