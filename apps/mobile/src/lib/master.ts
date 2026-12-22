// The phone's side of the Master (docs/specs/master/overview.md): the host's one Master, how its
// avatar is shown, and opening the person's one conversation with it.
// No React Native imports, so it is tested with bun.

import { MASTER_METHODS, type DeviceScope, type Master } from '@zomfy/protocol'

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

/**
 * The person's one conversation with the Master (docs/specs/master/overview.md#one-conversation): with
 * chats:operate the host answers it, making it when there is none; without, the one the Master
 * already has, or null.
 */
export async function masterConversation(
  connection: { request<T>(method: string, params?: unknown): Promise<T> },
  master: Pick<Master, 'conversationId'>,
  scopes: readonly DeviceScope[]
): Promise<string | null> {
  if (!scopes.includes('chats:operate')) return master.conversationId
  const { sessionId } = await connection.request<{ sessionId: string }>(MASTER_METHODS.masterConversation, {})
  return sessionId
}

/** Whether the Master row leads anywhere: the conversation exists, or this phone may make it. */
export const canOpen = (master: Pick<Master, 'conversationId'>, scopes: readonly DeviceScope[]): boolean =>
  master.conversationId !== null || scopes.includes('chats:operate')
