// Stop and Send that tell the truth on the phone (docs/specs/mobile/catch-up-2026-12.md, change 6;
// the desktop's docs/specs/reliable-stop.md). A prompt just sent keeps the chat working until the
// host reports the turn; Stop says "Stopping…" until the turn ends and offers Stop again after 12 s;
// a message written while a turn runs is queued behind it, as the desktop queues follow-ups, and
// goes back to the composer when the turn is stopped or fails. No React Native imports, so it is
// tested with bun.

import type { SessionStatus } from '@zomfy/protocol'

export const STOP_RETRY_MS = 12_000

/** A turn is on: it runs, or it waits on the person's answer. */
export const isBusy = (status: SessionStatus | undefined): boolean => status === 'working' || status === 'needs-you'

/** What this phone knows about a chat's turn that the host has not reported yet. */
export interface TurnLocal {
  /** A prompt this phone sent that the host has not yet reported running. */
  pendingSince?: number
  /** Stop was pressed; until then it says "Stopping…". */
  stoppingUntil?: number
}

/** The status a chat shows: working while a prompt this phone sent is on its way, else the host's. */
export function shownStatus(reported: SessionStatus | undefined, local: TurnLocal | undefined): SessionStatus | undefined {
  if (local?.pendingSince !== undefined && !isBusy(reported)) return 'working'
  return reported
}

/** A host report: what is left of the phone's own knowledge. Undefined when nothing is. */
export function afterReport(local: TurnLocal | undefined, reported: SessionStatus): TurnLocal | undefined {
  if (!local) return undefined
  // The host took the prompt: its reports are the truth from now on.
  const pendingSince = isBusy(reported) ? undefined : local.pendingSince
  // The turn ended: no longer stopping.
  const stoppingUntil = isBusy(reported) ? local.stoppingUntil : undefined
  const next: TurnLocal = { ...(pendingSince !== undefined ? { pendingSince } : {}), ...(stoppingUntil !== undefined ? { stoppingUntil } : {}) }
  return next.pendingSince === undefined && next.stoppingUntil === undefined ? undefined : next
}

/** The phone's prompt request settled (its turn ended, or it failed): only a Stop still pressed is left. */
export function afterSettled(local: TurnLocal | undefined): TurnLocal | undefined {
  return local?.stoppingUntil !== undefined ? { stoppingUntil: local.stoppingUntil } : undefined
}

export const isStopping =(local: TurnLocal | undefined, now: number): boolean => local?.stoppingUntil !== undefined && now < local.stoppingUntil

/**
 * The composer's buttons. While a turn is on, Stop takes Send's place ("Stopping…" once pressed);
 * with something written, the send button queues it behind the turn. Off line, the message queues
 * until the host is back.
 */
export function composerActions(s: { busy: boolean; stopping: boolean; hasText: boolean; connected: boolean }): { stop: 'stop' | 'stopping' | null; send: 'send' | 'queue' | null } {
  if (s.busy) return { stop: s.stopping ? 'stopping' : 'stop', send: s.hasText ? 'queue' : null }
  return { stop: null, send: s.connected ? 'send' : 'queue' }
}

/**
 * What a chat's queued follow-ups do when its turn ends: go out when it ended by itself; back to the
 * composer when it failed or was stopped, so what was written for that turn does not run into the
 * next one unread. Null while the turn is still on.
 */
export function followUpsAfter(from: SessionStatus | undefined, to: SessionStatus, stopped: boolean): 'send' | 'give-back' | null {
  if (isBusy(to) || !isBusy(from)) return null
  return to === 'error' || stopped ? 'give-back' : 'send'
}

/** Queued text put back ahead of what is in the composer now. */
export const givenBack = (texts: readonly string[], draft: string): string => [...texts, ...(draft.trim() ? [draft] : [])].join('\n\n')
