import { MASTER_NOTIFICATIONS, type AccessRequest, type Master, type MasterChatFrom, type MasterNotice, type RelayStatus } from '@zomfy/protocol'
// The Master's state as pure functions, for the master store and its tests (docs/specs/master/overview.md).

export interface MasterState {
  /** null until the daemon has answered, and when it keeps no Master. */
  master: Master | null
  relay: RelayStatus | null
  accessRequests: AccessRequest[]
  /** Notices for the person (a webhook refusing calls, or at its cap), shown in Needs you. */
  notices: MasterNotice[]
  /** The Master page the sidebar's Master row opens. */
  pageOpen: boolean
}

export const INITIAL_MASTER_STATE: MasterState = { master: null, relay: null, accessRequests: [], notices: [], pageOpen: false }

/** A Master notification applied to the state; unknown methods leave it as it was. */
export function reduceMasterNotification(state: MasterState, method: string, params: unknown): MasterState {
  switch (method) {
    case MASTER_NOTIFICATIONS.masterChanged:
      return { ...state, master: (params as { master: Master | null }).master }
    case MASTER_NOTIFICATIONS.relayStatusChanged:
      return { ...state, relay: params as RelayStatus }
    case MASTER_NOTIFICATIONS.accessRequestsChanged:
      return { ...state, accessRequests: (params as { requests: AccessRequest[] }).requests }
    case MASTER_NOTIFICATIONS.noticesChanged:
      return { ...state, notices: (params as { notices: MasterNotice[] }).notices }
    default:
      return state
  }
}

/**
 * The browser link to the thread a Master chat was asked from, when the source's id says where it is.
 * Discord ids (docs/specs/master/sources/discord.md): `<guild>:<channel>:<message>` for a mention,
 * whose thread has the message's id; `@me:<dm>:<message>` for a DM; `…:i<interaction>` for `/ask`.
 */
export function masterFromLink(from: MasterChatFrom | undefined): string | null {
  if (!from?.externalId) return null
  if (from.source === 'discord') {
    const [place, channel, message] = from.externalId.split(':')
    if (!place || !channel) return null
    if (place === '@me' || !message || message.startsWith('i')) return `https://discord.com/channels/${place}/${channel}`
    return `https://discord.com/channels/${place}/${message}`
  }
  if (/^https:\/\//.test(from.externalId)) return from.externalId
  return null
}
