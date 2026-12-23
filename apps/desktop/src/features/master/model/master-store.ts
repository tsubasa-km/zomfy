import { MASTER_NOTIFICATIONS, type Master, type MasterAsker, type MasterSource, type MasterSettings, type RelayStatus, type RelayWindowAction } from '@zomfy/protocol'
import { on } from '@/daemon/events'
import { LOCAL_HOST } from '@/daemon/hosts'
import { createExternalStore } from '@/stores/external-store'
import {
  requestAccessRequests,
  requestAnswerAccess,
  requestAskers,
  requestDismissNotice,
  requestConversation,
  requestFresh,
  requestMaster,
  requestNotices,
  requestPause,
  requestRelayAction,
  requestRelayPair,
  requestRelayStatus,
  requestRelayUnpair,
  requestUpdate
} from '../api/master-requests'
import { INITIAL_MASTER_STATE, reduceMasterNotification, type MasterState } from './master-state'

// The Master in this window (docs/specs/master/overview.md): the Master, the relay link and the
// access requests this computer's daemon holds, kept current from the daemon link's events.

const store = createExternalStore<MasterState>(INITIAL_MASTER_STATE)

export const useMaster = store.use
export const getMaster = store.get

function apply(method: string, params: unknown): void {
  store.update((s) => reduceMasterNotification(s, method, params))
}

/**
 * Follows the daemon link's events: this computer's daemon (the only one that keeps a Master) loads
 * it on connecting, and its notifications keep it current. Returns the function that stops it.
 */
export function startMasterEvents(): () => void {
  const stops = [
    on('host/connected', ({ hostId }) => {
      if (hostId === LOCAL_HOST) void loadMaster()
    }),
    on(MASTER_NOTIFICATIONS.masterChanged, (params) => apply(MASTER_NOTIFICATIONS.masterChanged, params)),
    on(MASTER_NOTIFICATIONS.relayStatusChanged, (params) => apply(MASTER_NOTIFICATIONS.relayStatusChanged, params)),
    on(MASTER_NOTIFICATIONS.accessRequestsChanged, (params) => apply(MASTER_NOTIFICATIONS.accessRequestsChanged, params)),
    on(MASTER_NOTIFICATIONS.noticesChanged, (params) => apply(MASTER_NOTIFICATIONS.noticesChanged, params))
  ]
  return () => {
    for (const stop of stops) stop()
  }
}

/**
 * Loads the Master, the relay status, access requests and notices from this computer's daemon, each
 * on its own: the Master row and the conversation's header must not wait on, or go with, the relay.
 * A part that fails keeps what the window had and is logged; the daemon's handlers only read, so it
 * fails with the link, and the link's next connect loads it again.
 */
async function loadMaster(): Promise<void> {
  await Promise.all([
    loadPart('the Master', requestMaster, (master) => ({ master })),
    loadPart('the relay status', requestRelayStatus, (relay) => ({ relay })),
    loadPart('access requests', requestAccessRequests, (accessRequests) => ({ accessRequests })),
    loadPart('notices', requestNotices, (notices) => ({ notices }))
  ])
}

async function loadPart<T>(what: string, load: () => Promise<T>, into: (value: T) => Partial<MasterState>): Promise<void> {
  try {
    const value = await load()
    store.update((s) => ({ ...s, ...into(value) }))
  } catch (error) {
    console.warn(`Could not load ${what} from this computer's daemon`, error)
  }
}

function keep(master: Master): Master {
  store.update((s) => ({ ...s, master }))
  return master
}

export async function updateMaster(patch: MasterSettings): Promise<Master> {
  return keep(await requestUpdate(patch))
}

export async function pauseMaster(paused: boolean): Promise<Master> {
  return keep(await requestPause(paused))
}

export async function setMasterAskers(source: MasterSource, askers: MasterAsker[]): Promise<Master> {
  return keep(await requestAskers(source, askers))
}

export async function answerAccessRequest(id: string, allow: boolean): Promise<void> {
  // Optimistic: the daemon's broadcast confirms it.
  store.update((s) => ({ ...s, accessRequests: s.accessRequests.filter((r) => r.id !== id) }))
  await requestAnswerAccess(id, allow)
}

export async function dismissMasterNotice(id: string): Promise<void> {
  // Optimistic, as access requests are.
  store.update((s) => ({ ...s, notices: s.notices.filter((n) => n.id !== id) }))
  await requestDismissNotice(id)
}

/** One relay action over this computer's link (minting a webhook, finding people); fails with no relay. */
export function relayAction(verb: RelayWindowAction, args: Record<string, unknown>, ref?: string): Promise<unknown> {
  return requestRelayAction(verb, args, ref)
}

export async function pairRelay(relayUrl: string, setupCode: string): Promise<RelayStatus> {
  const relay = await requestRelayPair(relayUrl.trim(), setupCode.trim())
  store.update((s) => ({ ...s, relay }))
  return relay
}

export async function unpairRelay(): Promise<RelayStatus> {
  const relay = await requestRelayUnpair()
  store.update((s) => ({ ...s, relay }))
  return relay
}

/**
 * Asks the daemon for the person's one conversation with the Master, returning its id: the daemon
 * makes it, once, when there is none. With `text`, the daemon queues it as a turn there.
 * app/master-chats brings it to the front.
 */
export function masterConversation(text?: string, fromSessionId?: string): Promise<string> {
  return requestConversation(text, fromSessionId)
}

/** Clears the conversation's agent context in place (Fresh start); refused while a turn runs. */
export function freshMasterStart(): Promise<void> {
  return requestFresh()
}
