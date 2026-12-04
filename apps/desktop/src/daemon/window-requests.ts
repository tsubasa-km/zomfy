// Requests a host makes of this window and waits on: an approval the person answers, a manager agent's
// tool call the window runs (manager/manager-calls). Which are open,
// how each is settled (answered here or elsewhere, expired), and the reply that goes back to the host.
// The daemon link hands each request here as it arrives and drops those of a link that closed.

import type * as acp from '@agentclientprotocol/sdk'
import { CHAT_META, MANAGER_METHODS, type ManagerCallParams, type ManagerCallResult, type PermissionAskResolved, type QuestionAnswers } from '@zomfy/protocol'
import { publish } from './events'

/** Approvals this window was asked, by request id; settled when answered or when the ask is gone. */
const pendingPermissions = new Map<string, { sessionId: string; hostId: string; askId?: string; settle: (optionId: string | null, answers?: Record<string, string>) => void }>()
/** Asks answered in another window or on a phone, by `${hostId} ${askId}`; one this window draws late closes at once. */
const resolvedAsks = new Set<string>()

/** Whether another client already answered this ask, so this window need not draw it. */
export function isResolvedAsk(hostId: string, askId: string): boolean {
  return resolvedAsks.has(`${hostId} ${askId}`)
}

/** Another client answered an ask (or the daemon withdrew it): this window's card for it closes. */
export function closeResolvedAsk(hostId: string, resolved: PermissionAskResolved): void {
  resolvedAsks.add(`${hostId} ${resolved.askId}`)
  if (resolvedAsks.size > 200) resolvedAsks.delete(resolvedAsks.values().next().value!)
  for (const entry of [...pendingPermissions.values()]) {
    if (entry.hostId === hostId && entry.askId === resolved.askId) entry.settle(resolved.optionId, resolved.answers)
  }
}

/** The daemon no longer waits on these (the turn ended, app/thread-events; or the link carrying them closed). */
export function expirePermissions(match: (entry: { sessionId: string; hostId: string }) => boolean): void {
  for (const entry of [...pendingPermissions.values()]) if (match(entry)) entry.settle(null)
}

/** False when no card of this window waits on `requestId`; otherwise answers it. */
export function settlePermission(requestId: string, optionId: string | null, answers?: Record<string, string>): boolean {
  const entry = pendingPermissions.get(requestId)
  if (!entry) return false
  entry.settle(optionId, answers)
  return true
}

/** Draws the approval (session/request_permission on the bus) and waits for its answer, the host's reply. */
export function askPermission(hostId: string, params: acp.RequestPermissionRequest, askId: string | undefined): Promise<acp.RequestPermissionResponse> {
  const requestId = crypto.randomUUID()
  publish('session/request_permission', { hostId, requestId, request: params })
  return new Promise((resolve) => {
    pendingPermissions.set(requestId, { sessionId: params.sessionId, hostId, ...(askId ? { askId } : {}), settle: (optionId, answers) => {
      if (!pendingPermissions.delete(requestId)) return
      publish('permission/settled', { sessionId: params.sessionId, requestId, optionId, ...(answers ? { answers } : {}) })
      resolve({
        outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' },
        ...(optionId && answers ? { _meta: { [CHAT_META.answers]: { answers } satisfies QuestionAnswers } } : {})
      })
    } })
  })
}

/** Waits on the window to know a thread, by request id (whenThreadKnown). */
const threadsWanted = new Map<string, () => void>()

/**
 * Resolves once whoever keeps the threads says it knows `sessionId` (thread/wanted, answered with
 * answerThreadWanted), or after `timeoutMs`: true when it was known, false when the wait ran out.
 */
export function whenThreadKnown(sessionId: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID()
    const timer = setTimeout(() => {
      threadsWanted.delete(requestId)
      resolve(false)
    }, timeoutMs)
    threadsWanted.set(requestId, () => {
      clearTimeout(timer)
      resolve(true)
    })
    publish('thread/wanted', { requestId, sessionId })
  })
}

/** The window knows the thread a thread/wanted asked about; false when nobody waits on it any more. */
export function answerThreadWanted(requestId: string): boolean {
  const answer = threadsWanted.get(requestId)
  if (!answer) return false
  threadsWanted.delete(requestId)
  answer()
  return true
}

/** Whether a thread/wanted still waits for its answer. */
export function isThreadWanted(requestId: string): boolean {
  return threadsWanted.has(requestId)
}

/** Manager calls this window was asked, by request id. */
const pendingManagerCalls = new Map<string, { hostId: string; resolve: (result: ManagerCallResult) => void; reject: (error: unknown) => void }>()

/** Hands a manager agent's call to whoever runs it (manager/manager-calls, on the bus) and waits for the reply. */
export function askManagerCall(hostId: string, params: ManagerCallParams): Promise<ManagerCallResult> {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID()
    pendingManagerCalls.set(requestId, { hostId, resolve, reject })
    publish(MANAGER_METHODS.managerCall, { hostId, requestId, params })
  })
}

/** The reply to a manager call (a result, or the error it failed with); false when nobody waits on it any more. */
export function answerManagerCall(requestId: string, reply: { result: ManagerCallResult } | { error: unknown }): boolean {
  const entry = pendingManagerCalls.get(requestId)
  if (!entry) return false
  pendingManagerCalls.delete(requestId)
  if ('result' in reply) entry.resolve(reply.result)
  else entry.reject(reply.error)
  return true
}

/** The link to a host closed: its approvals expire and its manager calls fail, as their replies would reach nobody. */
export function dropRequestsOf(hostId: string): void {
  expirePermissions((e) => e.hostId === hostId)
  for (const [requestId, entry] of [...pendingManagerCalls]) {
    if (entry.hostId === hostId) answerManagerCall(requestId, { error: new Error('The link to the host closed') })
  }
}
