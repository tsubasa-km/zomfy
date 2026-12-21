// The phone's side of the Master (docs/specs/master/overview.md): the host's one Master, its recent
// conversations, how its avatar is shown, and starting a conversation with it from a first message.
// No React Native imports, so it is tested with bun.

import { MASTER_METHODS, type DeviceScope, type Master, type SessionInfo } from '@zomfy/protocol'

export const RECENT_MASTER_CHATS = 10

/** A picture for an `http(s):` or `data:image/` avatar; otherwise one or two characters. */
export type MasterAvatarView = { kind: 'image'; uri: string } | { kind: 'text'; text: string }

export function masterAvatar(master: Pick<Master, 'name' | 'avatar'>): MasterAvatarView {
  const avatar = master.avatar?.trim() ?? ''
  if (/^(https?:|data:image\/)/.test(avatar)) return { kind: 'image', uri: avatar }
  if (avatar) return { kind: 'text', text: [...avatar].slice(0, 2).join('') }
  return { kind: 'text', text: (master.name.trim()[0] ?? 'M').toUpperCase() }
}

/** The same colour for a Master every time, from a short fixed palette. */
const PALETTE = ['#5b7cfa', '#2fa37a', '#c0682f', '#a05bd6', '#d1495b', '#2f8fb3', '#8a8f2f']
export function masterColour(id: string): string {
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[hash % PALETTE.length]!
}

const recency = (s: SessionInfo): number => s.lastActivityAt ?? s.createdAt

/** The Master's conversations, newest first, archived ones left out, at most `limit`. */
export function recentMasterChats(sessions: readonly SessionInfo[], limit = RECENT_MASTER_CHATS): SessionInfo[] {
  return sessions
    .filter((s) => s.origin === 'master' && !s.archived)
    .sort((a, b) => recency(b) - recency(a))
    .slice(0, limit)
}

/** Whether this phone may start a conversation with the Master. */
export const canTalk = (master: Pick<Master, 'paused'>, scopes: readonly DeviceScope[]): boolean =>
  !master.paused && scopes.includes('chats:operate')

export const NOTHING_TO_SEND = 'Nothing to send'

/** Starts a Master chat with `text` as its first turn (the daemon runs it) and returns the chat's id. */
export async function startMasterChat(connection: { request<T>(method: string, params?: unknown): Promise<T> }, text: string): Promise<string> {
  const prompt = text.trim()
  if (!prompt) throw new Error(NOTHING_TO_SEND)
  const { sessionId } = await connection.request<{ sessionId: string }>(MASTER_METHODS.masterChatCreate, { text: prompt })
  return sessionId
}
