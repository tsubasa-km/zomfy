import { describe, expect, test } from 'bun:test'
import { sendChordOf } from '../src/lib/chat-send-chord.ts'
import { migrateSettings, SETTINGS_REVISION } from '../src/stores/settings-store.ts'

const key = (over: Partial<{ key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }>) => ({
  key: 'Enter',
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...over
})

describe('send chords (docs/specs/send-and-new-thread.md)', () => {
  test('with Enter to send: Enter sends, Shift+Enter is a newline, Ctrl+Shift+Enter sends and opens New thread', () => {
    expect(sendChordOf(key({}), 'enter')).toBe('send')
    expect(sendChordOf(key({ shiftKey: true }), 'enter')).toBeNull()
    expect(sendChordOf(key({ ctrlKey: true }), 'enter')).toBe('send')
    expect(sendChordOf(key({ ctrlKey: true, shiftKey: true }), 'enter')).toBe('send-new-thread')
  })

  test('with Ctrl+Enter to send: Enter and Shift+Enter are newlines, Ctrl+Shift+Enter sends and opens New thread', () => {
    expect(sendChordOf(key({}), 'mod-enter')).toBeNull()
    expect(sendChordOf(key({ shiftKey: true }), 'mod-enter')).toBeNull()
    expect(sendChordOf(key({ ctrlKey: true }), 'mod-enter')).toBe('send')
    expect(sendChordOf(key({ ctrlKey: true, shiftKey: true }), 'mod-enter')).toBe('send-new-thread')
  })

  test('Alt and other keys never send', () => {
    expect(sendChordOf(key({ altKey: true }), 'enter')).toBeNull()
    expect(sendChordOf(key({ altKey: true, ctrlKey: true, shiftKey: true }), 'enter')).toBeNull()
    expect(sendChordOf(key({ key: 'a', ctrlKey: true }), 'enter')).toBeNull()
  })
})

describe('the After sending setting', () => {
  test('is migrated away', () => {
    const moved = migrateSettings({ settingsRevision: 2, chatAfterSend: 'new-chat', chatSendKey: 'enter' })
    expect(moved).not.toHaveProperty('chatAfterSend')
    expect(moved.chatSendKey).toBe('enter')
    expect(moved.settingsRevision).toBe(SETTINGS_REVISION)
  })
})
