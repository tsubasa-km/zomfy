// Push on the phone (docs/specs/mobile/push.md): which kinds the person wants, what the phone tells
// each host, where a tapped notification leads, and which shown notifications a newer one or an
// opened chat replaces. No React Native imports, so it is tested with bun; src/ui/push-setup.ts
// does the rest with expo-notifications.

import { ALWAYS_PUSHED, isPushKind, PUSH_KINDS, type PushKind } from '@zomfy/protocol'

/** The kinds the person can turn off; approvals and questions are always on. */
export const OPTIONAL_PUSH_KINDS: readonly PushKind[] = PUSH_KINDS.filter((kind) => !ALWAYS_PUSHED.includes(kind))

/** Every optional kind on, until the person turns one off. */
export const DEFAULT_PUSH_KINDS: readonly PushKind[] = OPTIONAL_PUSH_KINDS

export function parsePushKinds(text: string | null): PushKind[] {
  if (text === null) return [...DEFAULT_PUSH_KINDS]
  try {
    const value: unknown = JSON.parse(text)
    return Array.isArray(value) ? value.filter(isPushKind).filter((kind) => OPTIONAL_PUSH_KINDS.includes(kind)) : [...DEFAULT_PUSH_KINDS]
  } catch {
    return [...DEFAULT_PUSH_KINDS]
  }
}

export const toggleKind = (kinds: readonly PushKind[], kind: PushKind): PushKind[] =>
  kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind]

/** What the phone sends a host with `_harness/devices/setPush`, and the key that says whether it changed. */
export function registration(token: string | null, kinds: readonly PushKind[]): { params: { token: string | null; kinds: PushKind[] }; key: string } {
  const params = { token, kinds: [...kinds].sort() }
  return { params, key: JSON.stringify(params) }
}

/** The chat a tapped notification opens, when it is about a chat of a host this phone is paired with. */
export function routeOfPush(data: unknown, pairedHostIds: readonly string[]): { hostId: string; sessionId: string } | null {
  if (!data || typeof data !== 'object') return null
  const { hostId, sessionId } = data as { hostId?: unknown; sessionId?: unknown }
  if (typeof hostId !== 'string' || typeof sessionId !== 'string' || !sessionId) return null
  return pairedHostIds.includes(hostId) ? { hostId, sessionId } : null
}

export interface ShownNotification {
  id: string
  data: unknown
  date: number
}

const dataOf = (n: ShownNotification): { tag?: unknown; hostId?: unknown; sessionId?: unknown } =>
  n.data && typeof n.data === 'object' ? (n.data as { tag?: unknown; hostId?: unknown; sessionId?: unknown }) : {}

/**
 * The shown notifications a newer one with the same tag replaces (Expo has no tag of its own, so the
 * Hub puts the daemon's tag in `data`): every one of that tag but the newest.
 */
export function replacedByNewer(shown: readonly ShownNotification[], tag: string): string[] {
  const same = shown.filter((n) => dataOf(n).tag === tag).sort((a, b) => b.date - a.date)
  return same.slice(1).map((n) => n.id)
}

/** The shown notifications about a chat the person just opened. */
export function aboutChat(shown: readonly ShownNotification[], hostId: string, sessionId: string): string[] {
  return shown.filter((n) => dataOf(n).hostId === hostId && dataOf(n).sessionId === sessionId).map((n) => n.id)
}
