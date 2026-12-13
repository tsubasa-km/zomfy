import { describe, expect, test } from 'bun:test'
import type { SessionInfo, TodoItem } from '@zomfy/protocol'
import { chatLink, DONE_LINGER_MS, inboxEntries, inTodos, linkedChat } from './inbox'

const NOW = 1_000_000_000
const chat = { id: 's1' } as SessionInfo
const todo = (id: string, extra: Partial<TodoItem> = {}): TodoItem => ({ id, text: `do ${id}`, done: false, createdAt: NOW - 1000, ...extra })

describe('the Inbox on Now', () => {
  test('open items across hosts, newest first; one just checked off stays a moment, then leaves', () => {
    const entries = inboxEntries(
      [
        { hostId: 'h1', sessions: [], todos: [todo('old', { createdAt: NOW - 5000 }), todo('ticked', { done: true, doneAt: NOW - 1000 }), todo('long-done', { done: true, doneAt: NOW - DONE_LINGER_MS })] },
        { hostId: 'h2', sessions: [], todos: [todo('new', { createdAt: NOW - 10 })] },
        { hostId: 'h3', sessions: [], todos: null }
      ],
      NOW
    )
    expect(entries.map((e) => e.key)).toEqual(['h2/new', 'h1/old', 'h1/ticked'])
  })

  test("an item opens its chat only on the host whose list holds it, when the chat is there", () => {
    const host = { hostId: 'h1', sessions: [chat] }
    expect(linkedChat({ link: { hostId: 'local', sessionId: 's1' } }, host)).toEqual({ hostId: 'h1', sessionId: 's1' })
    expect(linkedChat({ link: { hostId: 'local', sessionId: 'gone' } }, host)).toBeNull()
    // The desktop's name for a remote host: the phone cannot tell which paired host that is.
    expect(linkedChat({ link: { hostId: 'ssh:build', sessionId: 's1' } }, host)).toBeNull()
    expect(linkedChat({ link: { hostId: 'local', folderId: 'f1' } }, host)).toBeNull()
    expect(linkedChat({}, host)).toBeNull()
  })

  test('Add to Inbox: an action already in the list, open or done, is marked; its link points back to the chat', () => {
    expect(inTodos([todo('a', { text: 'Ship it', done: true })], 'Ship it')).toBe(true)
    expect(inTodos([todo('a')], 'Ship it')).toBe(false)
    expect(inTodos(null, 'Ship it')).toBe(false)
    expect(chatLink({ id: 's1', folderId: 'f1' })).toEqual({ hostId: 'local', folderId: 'f1', sessionId: 's1' })
    expect(chatLink({ id: 's1', folderId: null })).toEqual({ hostId: 'local', sessionId: 's1' })
  })
})
