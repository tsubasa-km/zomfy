// The Master (docs/specs/master/overview.md): the person's one secretary agent, kept by the desktop
// computer's own daemon, asked from Zomfy, the phone and, through the person's own Zomfy Relay, from
// Discord, Slack, GitHub, Linear and webhooks. These are the methods the windows and phones call; the
// daemon ↔ relay messages live in @zomfy/relay-contract, which keeps its own names (`bots`, `botId`).

import type { ChatAgentId } from './chat-agents'
import type { ChatPermissionMode } from './sessions'

export type MasterSource = 'discord' | 'slack' | 'github' | 'linear'

export interface MasterAsker {
  /** The person's id on that source. */
  id: string
  /** Shown in settings; the source's own display name when known. */
  name?: string
  role: 'owner' | 'member'
}

export interface Master {
  /** Stable; the relay knows the Master by it (its one bot's `botId`). */
  id: string
  name: string
  avatar: string | null
  agent: ChatAgentId
  model: string | null
  /** `default` (ask for approval) unless the person chose another. */
  permissionMode: ChatPermissionMode
  /** Its home `~/zomfy/master`, a place of no project. */
  homeFolderId: string
  owner: Partial<Record<MasterSource, string>>
  askers: Partial<Record<MasterSource, MasterAsker[]>>
  paused: boolean
  createdAt: number
  /**
   * The person's one conversation with the Master (docs/specs/master/overview.md#one-conversation);
   * null until it is first needed.
   */
  conversationId: string | null
}

/** What Settings → Master may change. */
export type MasterSettings = Partial<Pick<Master, 'name' | 'avatar' | 'agent' | 'model' | 'permissionMode' | 'owner' | 'askers'>>

export type RelayState =
  /** No relay configured: the Master answers in Zomfy only. */
  | 'unpaired'
  | 'connecting'
  | 'online'
  /** Waiting to reconnect after a drop; `retryAt` says when. */
  | 'offline'
  /** The relay refused the host key (revoked or reset); pair again. */
  | 'unauthorized'

export interface RelayStatus {
  state: RelayState
  relayUrl: string | null
  hostId: string | null
  /** Sources the relay has secrets for, from its `/health`. */
  sources: string[]
  lastConnectedAt: number | null
  retryAt: number | null
  error: string | null
  /**
   * The relay's features served now (`phone`, `discord`, … `webhooks`), from its `/health`
   * (docs/specs/relay-settings.md). Absent until the relay's health was read.
   */
  features?: string[]
  /** For a wanted source, the names of the secrets the relay still lacks; names only. */
  missing?: Record<string, string[]>
  /** Whether the relay's features come from its `FEATURES` variable or from which secrets are set. */
  featuresFrom?: 'FEATURES' | 'secrets'
  /** The relay's own version, from `/health`. */
  relayVersion?: string
}

export interface AccessRequest {
  id: string
  source: MasterSource
  requester: { id: string; name: string }
  message: string | null
  createdAt: number
}

/** Something the person should know that is not a question: a webhook refused in a burst or at its cap. */
export interface MasterNotice {
  id: string
  kind: 'webhook_alert'
  /** The hook it is about. */
  hookId: string | null
  condition: 'refusal_burst' | 'cap_reached'
  count: number | null
  createdAt: number
}

/** Relay actions a window may ask for (managing the Master's hooks, finding people for Who can ask). */
export const RELAY_WINDOW_ACTIONS = [
  'capabilities',
  'find',
  'webhook.mint',
  'webhook.list',
  'webhook.state',
  'webhook.rotate',
  'webhook.secret',
  'webhook.delete'
] as const
export type RelayWindowAction = (typeof RELAY_WINDOW_ACTIONS)[number]

export const MASTER_METHODS = {
  /** The Master; null on a host that keeps none (a WSL or SSH host). */
  masterGet: '_harness/master/get',
  masterUpdate: '_harness/master/update',
  masterPause: '_harness/master/pause',
  masterAskers: '_harness/master/askers',
  /** The person's one conversation with the Master, made when there is none; with `text`, a turn in it. */
  masterConversation: '_harness/master/conversation',
  /** Clears the conversation's agent context in place; its transcript stays. */
  masterFresh: '_harness/master/fresh',
  masterAccessRequests: '_harness/master/accessRequests',
  masterAnswerAccessRequest: '_harness/master/answerAccessRequest',
  /** Notices for the person (Needs you), and dismissing one. */
  masterNotices: '_harness/master/notices',
  masterDismissNotice: '_harness/master/dismissNotice',
  /** One relay action (`RELAY_WINDOW_ACTIONS`) over the host's link; fails when the relay is not linked. */
  masterAction: '_harness/master/action',
  relayStatus: '_harness/relay/status',
  relayPair: '_harness/relay/pair',
  relayUnpair: '_harness/relay/unpair'
} as const

export const MASTER_NOTIFICATIONS = {
  /** After any change: `{ master: Master | null }`. */
  masterChanged: '_harness/master/changed',
  /** A `RelayStatus`. */
  relayStatusChanged: '_harness/relay/statusChanged',
  /** Pending access requests after one arrives or is answered: `{ requests: AccessRequest[] }`. */
  accessRequestsChanged: '_harness/master/accessRequestsChanged',
  /** `{ notices: MasterNotice[] }` after one arrives or is dismissed. */
  noticesChanged: '_harness/master/noticesChanged'
} as const

export interface MasterNotifications {
  [MASTER_NOTIFICATIONS.masterChanged]: { master: Master | null }
  [MASTER_NOTIFICATIONS.relayStatusChanged]: RelayStatus
  [MASTER_NOTIFICATIONS.accessRequestsChanged]: { requests: AccessRequest[] }
  [MASTER_NOTIFICATIONS.noticesChanged]: { notices: MasterNotice[] }
}

export interface MasterRequests {
  [MASTER_METHODS.masterGet]: { params: Record<string, never>; result: { master: Master | null } }
  [MASTER_METHODS.masterUpdate]: { params: { patch: MasterSettings }; result: Master }
  [MASTER_METHODS.masterPause]: { params: { paused: boolean }; result: Master }
  [MASTER_METHODS.masterAskers]: { params: { source: MasterSource; askers: MasterAsker[] }; result: Master }
  /**
   * The conversation's session id: the Master's `conversationId`, else the person's newest Zomfy chat
   * with the Master, adopted, else a new chat, made once however many ask at once. With `text`, the
   * daemon runs it as a turn there after any running one. `fromSessionId` is the chat a `@master …`
   * prompt was typed in.
   */
  [MASTER_METHODS.masterConversation]: { params: { text?: string; fromSessionId?: string }; result: { sessionId: string } }
  /** Refused while a turn runs in the conversation. */
  [MASTER_METHODS.masterFresh]: { params: Record<string, never>; result: Record<string, never> }
  [MASTER_METHODS.masterAccessRequests]: { params: Record<string, never>; result: { requests: AccessRequest[] } }
  [MASTER_METHODS.masterAnswerAccessRequest]: { params: { id: string; allow: boolean }; result: Record<string, never> }
  [MASTER_METHODS.masterNotices]: { params: Record<string, never>; result: { notices: MasterNotice[] } }
  [MASTER_METHODS.masterDismissNotice]: { params: { id: string }; result: Record<string, never> }
  [MASTER_METHODS.masterAction]: {
    params: { verb: RelayWindowAction; ref?: string; args?: Record<string, unknown> }
    result: { result: unknown }
  }
  [MASTER_METHODS.relayStatus]: { params: Record<string, never>; result: RelayStatus }
  /** Registers this host with the relay (setup code or host invite) and connects. */
  [MASTER_METHODS.relayPair]: {
    params: { relayUrl: string; setupCode?: string; invite?: string; hostName?: string }
    result: RelayStatus
  }
  /** Forgets the relay and the host key locally. */
  [MASTER_METHODS.relayUnpair]: { params: Record<string, never>; result: RelayStatus }
}
