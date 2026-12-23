import {
  MASTER_METHODS,
  type AccessRequest,
  type Master,
  type MasterAsker,
  type MasterNotice,
  type MasterSettings,
  type MasterSource,
  type RelayStatus,
  type RelayWindowAction
} from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { LOCAL_HOST } from '@/daemon/hosts'

// The Master's requests to this computer's daemon (docs/specs/master/overview.md), and the relay's
// pairing: the Master and its relay live on the local host only.

export async function requestMaster(): Promise<Master | null> {
  return (await harnessRequest(MASTER_METHODS.masterGet, {}, LOCAL_HOST)).master
}

export function requestRelayStatus(): Promise<RelayStatus> {
  return harnessRequest(MASTER_METHODS.relayStatus, {}, LOCAL_HOST)
}

export async function requestAccessRequests(): Promise<AccessRequest[]> {
  return (await harnessRequest(MASTER_METHODS.masterAccessRequests, {}, LOCAL_HOST)).requests
}

export async function requestNotices(): Promise<MasterNotice[]> {
  return (await harnessRequest(MASTER_METHODS.masterNotices, {}, LOCAL_HOST)).notices
}

export function requestUpdate(patch: MasterSettings): Promise<Master> {
  return harnessRequest(MASTER_METHODS.masterUpdate, { patch }, LOCAL_HOST)
}

export function requestPause(paused: boolean): Promise<Master> {
  return harnessRequest(MASTER_METHODS.masterPause, { paused }, LOCAL_HOST)
}

export function requestAskers(source: MasterSource, askers: MasterAsker[]): Promise<Master> {
  return harnessRequest(MASTER_METHODS.masterAskers, { source, askers }, LOCAL_HOST)
}

export async function requestAnswerAccess(id: string, allow: boolean): Promise<void> {
  await harnessRequest(MASTER_METHODS.masterAnswerAccessRequest, { id, allow }, LOCAL_HOST)
}

export async function requestDismissNotice(id: string): Promise<void> {
  await harnessRequest(MASTER_METHODS.masterDismissNotice, { id }, LOCAL_HOST)
}

/** One relay action over this computer's link (minting a webhook, finding people); fails with no relay. */
export async function requestRelayAction(verb: RelayWindowAction, args: Record<string, unknown>, ref?: string): Promise<unknown> {
  return (await harnessRequest(MASTER_METHODS.masterAction, { verb, args, ...(ref ? { ref } : {}) }, LOCAL_HOST)).result
}

export function requestRelayPair(relayUrl: string, setupCode: string): Promise<RelayStatus> {
  return harnessRequest(MASTER_METHODS.relayPair, { relayUrl, setupCode }, LOCAL_HOST)
}

export function requestRelayUnpair(): Promise<RelayStatus> {
  return harnessRequest(MASTER_METHODS.relayUnpair, {}, LOCAL_HOST)
}

/**
 * The person's one conversation with the Master, which the daemon makes when there is none; with
 * `text`, the daemon queues it as a turn there (docs/specs/master/overview.md#one-conversation).
 */
export async function requestConversation(text?: string, fromSessionId?: string): Promise<string> {
  const params = { ...(text ? { text } : {}), ...(fromSessionId ? { fromSessionId } : {}) }
  return (await harnessRequest(MASTER_METHODS.masterConversation, params, LOCAL_HOST)).sessionId
}

/** Clears the conversation's agent context in place; refused while a turn runs. */
export async function requestFresh(): Promise<void> {
  await harnessRequest(MASTER_METHODS.masterFresh, {}, LOCAL_HOST)
}
