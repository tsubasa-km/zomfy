import { describe, expect, test } from 'bun:test'
import { notificationTitle } from '../src/agent-notifications'
import { CHAT } from '../src/i18n/ja/chat'

// docs/specs/codex-and-acp-parity.md, Notifications.

describe('notificationTitle', () => {
  test("names the thread's own agent, not always Claude", () => {
    expect(notificationTitle('claude', 'needs-you', 'web')).toBe('Claude needs you · web')
    expect(notificationTitle('codex', 'needs-you', 'web')).toBe('Codex needs you · web')
    expect(notificationTitle('gemini', 'finished', 'api')).toBe('Gemini finished · api')
    expect(notificationTitle('opencode', 'error', 'api')).toContain('stopped with an error · api')
    expect(notificationTitle('codex', 'finished', 'api')).not.toContain('Claude')
  })

  test('every title has its Japanese with the agent filled in', () => {
    for (const key of ['{agent} needs you · {folder}', '{agent} stopped with an error · {folder}', '{agent} finished · {folder}']) {
      expect(CHAT[key]).toContain('{agent}')
      expect(CHAT[key]).toContain('{folder}')
    }
  })
})
