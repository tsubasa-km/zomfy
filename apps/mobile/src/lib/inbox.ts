// The Inbox's To do list on the phone (docs/specs/mobile/catch-up-2026-12.md, change 12): the open
// items of every paired host's list under the threads on Now, checked off with a tap; an item just
// checked off stays a moment, struck through, so a slip can be taken back. An item linked to a chat
// opens it. No React Native imports, so it is tested with bun.

import type { SessionInfo, TodoItem, TodoLink } from '@zomfy/protocol'

/** How long an item checked off stays in the list, struck through, before it leaves. */
export const DONE_LINGER_MS = 2 * 60_000

/**
 * The host a link names as the daemon itself. The desktop's lists live on its own daemon, which
 * links its chats as 'local'; other ids are the desktop's names for its remote hosts, which a phone
 * cannot match to the hosts it paired with.
 */
export const LOCAL_LINK_HOST = 'local'

export interface InboxHost {
  hostId: string
  todos: readonly TodoItem[] | null
  sessions: readonly SessionInfo[]
}

export interface InboxEntry {
  key: string
  hostId: string
  todo: TodoItem
  /** The chat the item opens: on the host whose list holds it; null when it links nowhere the phone can open. */
  opens: { hostId: string; sessionId: string } | null
}

/** The chat an item opens, when it links a chat of the host whose list holds it and that chat is there. */
export function linkedChat(todo: Pick<TodoItem, 'link'>, host: Pick<InboxHost, 'hostId' | 'sessions'>): InboxEntry['opens'] {
  const link = todo.link
  if (!link?.sessionId || link.hostId !== LOCAL_LINK_HOST) return null
  return host.sessions.some((s) => s.id === link.sessionId) ? { hostId: host.hostId, sessionId: link.sessionId } : null
}

/** Open items across hosts, newest first, then those checked off in the last two minutes. */
export function inboxEntries(hosts: readonly InboxHost[], now = Date.now()): InboxEntry[] {
  const entries = hosts.flatMap((host) =>
    (host.todos ?? [])
      .filter((todo) => !todo.done || (todo.doneAt !== undefined && now - todo.doneAt < DONE_LINGER_MS))
      .map((todo): InboxEntry => ({ key: `${host.hostId}/${todo.id}`, hostId: host.hostId, todo, opens: linkedChat(todo, host) }))
  )
  const open = entries.filter((e) => !e.todo.done).sort((a, b) => b.todo.createdAt - a.todo.createdAt)
  const done = entries.filter((e) => e.todo.done).sort((a, b) => (b.todo.doneAt ?? 0) - (a.todo.doneAt ?? 0))
  return [...open, ...done]
}

/** Whether a Next steps action is in the list already, open or done, matched by its text (as the desktop does). */
export const inTodos = (todos: readonly TodoItem[] | null, text: string): boolean => Boolean(todos?.some((todo) => todo.text === text))

/** The link a Next steps action carries back to its chat, as the desktop writes it: on the daemon itself. */
export const chatLink = (info: Pick<SessionInfo, 'id' | 'folderId'>): TodoLink => ({
  hostId: LOCAL_LINK_HOST,
  ...(info.folderId ? { folderId: info.folderId } : {}),
  sessionId: info.id
})
