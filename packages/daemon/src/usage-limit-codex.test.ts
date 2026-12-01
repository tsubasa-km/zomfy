import { describe, expect, test } from 'bun:test'
import { detectUsageLimit, parseResetTime } from './usage-limit.ts'
import { codexErrorText } from './codex-app-server.ts'
import { parseFakeUsageLimit, FakeUsageLimit } from './fake-usage-limit.ts'

// Codex and other ACP agents' usage limits (docs/specs/workflow-usage-limits.md).

const NOW = new Date(2026, 11, 1, 10, 0).getTime()

describe('Codex usage limits', () => {
  test('"try again at" a clock time', () => {
    const text = "You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at 3:45 PM."
    expect(detectUsageLimit({ text }, NOW)).toEqual({ resetsAt: new Date(2026, 11, 1, 15, 45).getTime() })
  })

  test('"try again at" a date and time', () => {
    expect(parseResetTime('or try again at Dec 9th, 2026 4:32 PM.', NOW)).toBe(new Date(2026, 11, 9, 16, 32).getTime())
  })

  test('"try again in" a duration', () => {
    expect(parseResetTime('try again in 1 hour 5 minutes.', NOW)).toBe(NOW + 65 * 60_000)
    expect(parseResetTime('try again in 2 days 3 hours', NOW)).toBe(NOW + (2 * 24 + 3) * 3_600_000)
  })

  test('a limit with no reset, and errors that are not limits', () => {
    expect(detectUsageLimit({ text: 'usage_limit_exceeded' }, NOW)).toEqual({ resetsAt: null })
    expect(detectUsageLimit({ text: '429 Too Many Requests' }, NOW)).toEqual({ resetsAt: null })
    expect(detectUsageLimit({ text: 'stream disconnected before completion' }, NOW)).toBeUndefined()
  })

  test("App Server's usageLimitExceeded reads as a usage limit whatever its message", () => {
    expect(codexErrorText({ message: 'Request failed', codexErrorInfo: 'usageLimitExceeded' })).toBe('Usage limit reached: Request failed')
    expect(codexErrorText({ message: "You've hit your usage limit.", codexErrorInfo: 'usageLimitExceeded' })).toBe("You've hit your usage limit.")
    expect(codexErrorText({ message: 'Bad request', codexErrorInfo: 'badRequest' })).toBe('Bad request')
    expect(detectUsageLimit({ text: codexErrorText({ message: 'x', codexErrorInfo: 'usageLimitExceeded' }) }, NOW)).toEqual({ resetsAt: null })
  })
})

describe('ZOMFY_FAKE_USAGE_LIMIT', () => {
  test('parses agent, seconds and times', () => {
    expect(parseFakeUsageLimit('claude')).toEqual({ agent: 'claude', seconds: 120, times: 1 })
    expect(parseFakeUsageLimit('codex:30:2')).toEqual({ agent: 'codex', seconds: 30, times: 2 })
    expect(parseFakeUsageLimit('nobody:30')).toBeNull()
    expect(parseFakeUsageLimit(undefined)).toBeNull()
  })

  test('limits only that agent, as many times as asked', () => {
    const fake = new FakeUsageLimit({ agent: 'claude', seconds: 60, times: 1 })
    expect(fake.take('codex', NOW)).toBeNull()
    expect(fake.take('claude', NOW)).toEqual({ resetsAt: NOW + 60_000 })
    expect(fake.take('claude', NOW)).toBeNull()
  })
})
