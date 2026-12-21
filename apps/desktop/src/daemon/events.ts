// The daemon link's typed event bus (plan step L15; rule R11 in docs/refactor/rules.md). The daemon
// layer publishes what hosts tell the window; the models that own the facts subscribe (through app/
// coordinators until features own their stores), so the link imports no store. One map names every
// event and its payload, built from the protocol's and the ACP SDK's types; dispatch is synchronous,
// in subscription order, so a publish has the same effect, at the same moment, as the call it replaced.

import type * as acp from '@agentclientprotocol/sdk'
import {
  HARNESS_NOTIFICATIONS,
  MANAGER_METHODS,
  MASTER_NOTIFICATIONS,
  TURN_RECOVERY_NOTIFICATIONS,
  type HarnessState,
  type ManagerCallParams,
  type MasterNotifications,
  type SessionInfo
} from '@zomfy/protocol'

export interface DaemonEvents {
  /** A host's thread list: broadcast when it changes, and answered when the window connects. */
  [HARNESS_NOTIFICATIONS.sessionsChanged]: { hostId: string; sessions: SessionInfo[] }
  /** One streamed change to a thread's transcript (not one held back by a replay). */
  'session/update': acp.SessionNotification
  /** A transcript replayed in full: its updates and the live ones that raced the replay, in order. */
  'session/replayed': { sessionId: string; notifications: acp.SessionNotification[] }
  /** A host asked this window for an approval; `requestId` names the card that answers it. */
  'session/request_permission': { hostId: string; requestId: string; request: acp.RequestPermissionRequest }
  /**
   * The daemon link needs the window to know a thread before it goes on (an approval asked right after
   * connecting, before the thread list arrived); answerThreadWanted(requestId) says it does.
   */
  'thread/wanted': { requestId: string; sessionId: string }
  /** An approval was answered (here, elsewhere) or expired (`optionId` null). */
  'permission/settled': { sessionId: string; requestId: string; optionId: string | null; answers?: Record<string, string> }
  /** A host's projects and worktrees: broadcast when they change, and answered when the window connects. */
  [HARNESS_NOTIFICATIONS.stateChanged]: { hostId: string; harness: HarnessState }
  /** This window's link to a host is up again (or for the first time), its state and threads applied. */
  'host/connected': { hostId: string }
  /** The person disconnected this window from a host; its daemon keeps running. */
  'host/forgotten': { hostId: string }
  /** A host resumed a chat on its own (a usage limit reset). */
  [TURN_RECOVERY_NOTIFICATIONS.autoResumed]: { sessionId: string }
  /** A manager agent on a host called a tool this window runs; answerManagerCall(requestId, …) replies. */
  [MANAGER_METHODS.managerCall]: { hostId: string; requestId: string; params: ManagerCallParams }
  /** This computer's Master changed (null: its daemon keeps none). Only the local host's are published. */
  [MASTER_NOTIFICATIONS.masterChanged]: MasterNotifications[typeof MASTER_NOTIFICATIONS.masterChanged]
  /** This computer's link to Zomfy Relay changed. */
  [MASTER_NOTIFICATIONS.relayStatusChanged]: MasterNotifications[typeof MASTER_NOTIFICATIONS.relayStatusChanged]
  /** The Master's pending access requests, after one arrives or is answered. */
  [MASTER_NOTIFICATIONS.accessRequestsChanged]: MasterNotifications[typeof MASTER_NOTIFICATIONS.accessRequestsChanged]
  /** The Master's notices for the person, after one arrives or is dismissed. */
  [MASTER_NOTIFICATIONS.noticesChanged]: MasterNotifications[typeof MASTER_NOTIFICATIONS.noticesChanged]
}

export type DaemonEvent = keyof DaemonEvents

type Handler<E extends DaemonEvent> = (payload: DaemonEvents[E]) => void
const handlers = new Map<DaemonEvent, Set<Handler<DaemonEvent>>>()

/** A handler whose payload is typed `any` or `unknown` would take every shape: it does not compile. */
type Typed<H extends (payload: never) => void> = unknown extends Parameters<H>[0] ? never : H

/** Calls `handler` with every `event` published from now on; returns the unsubscribe function. */
export function on<E extends DaemonEvent, H extends Handler<E>>(event: E, handler: Typed<H>): () => void {
  let set = handlers.get(event)
  if (!set) handlers.set(event, (set = new Set()))
  const entry = handler as unknown as Handler<DaemonEvent>
  set.add(entry)
  return () => set.delete(entry)
}

/** For the daemon layer only (rule R11): hands `payload` to every subscriber of `event`, now. */
export function publish<E extends DaemonEvent>(event: E, payload: DaemonEvents[E]): void {
  for (const handler of [...(handlers.get(event) ?? [])]) (handler as unknown as Handler<E>)(payload)
}
