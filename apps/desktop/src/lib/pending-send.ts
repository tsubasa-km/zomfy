import type { SessionStatus } from '@zomfy/protocol'

/** A chat's turn state as a host reports it. */
export interface ReportedTurn {
  status: SessionStatus
  turnStartedAt: number | null
}

/**
 * A prompt (or a resume) this window sent that the host has not yet reported running. The thread's
 * record keeps what the host reports; while this is set, the thread shows as working. Until the host
 * takes the prompt, a session list it sent before still says idle: shown as is, the Stop button would
 * turn back into Send (and a second send would replace the first turn), and the follow-up queue would
 * send its next message into the turn that is only starting.
 */
export interface PendingSend {
  /** Shown as the turn's start; null once the request failed to reach the host. */
  sentAt: number | null
  /** While the request is in flight, a host report of a turn that is not running is held back. */
  holdsReports: boolean
  /** A report was held back: once the request settles, it is the truth. */
  heard: boolean
}

/** A send in flight: reports are held until the host says the turn runs. */
export function startSend(sentAt: number): PendingSend {
  return { sentAt, holdsReports: true, heard: false }
}

/** Shown at once, until the host's next report of any kind (a resumed turn). */
export function startResume(sentAt: number): PendingSend {
  return { sentAt, holdsReports: false, heard: false }
}

/** What a thread shows: working while something is pending, else what the host reported. */
export function shownTurn(reported: ReportedTurn, pending: PendingSend | undefined): ReportedTurn {
  return pending ? { status: 'working', turnStartedAt: pending.sentAt } : reported
}

/** A host report arrived: the pending send it ends (undefined), or the one that still holds. */
export function afterReport(pending: PendingSend | undefined, reported: ReportedTurn): PendingSend | undefined {
  if (!pending || !pending.holdsReports) return undefined
  if (reported.status === 'working' || reported.status === 'needs-you') return undefined
  return pending.heard ? pending : { ...pending, heard: true }
}

/**
 * The request settled. With `apply`, a report held back while it was in flight is the truth now (the
 * send ends); with none, the thread keeps showing working until the host's next report. `failed` also
 * stops the shown turn clock. Without `apply` the send ends and the thread shows what the host last
 * reported.
 */
export function afterRequest(pending: PendingSend, outcome: 'not-sent' | 'replied' | 'failed'): PendingSend | undefined {
  if (outcome === 'not-sent' || pending.heard) return undefined
  return { sentAt: outcome === 'failed' ? null : pending.sentAt, holdsReports: false, heard: false }
}
