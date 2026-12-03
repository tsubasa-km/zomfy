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
  /** Which send this is: a later send to the same chat takes its place. */
  token: symbol
  /** Shown as the turn's start; null once the request failed to reach the host. */
  sentAt: number | null
  /** While the request is in flight, a host report of a turn that is not running is held back. */
  holdsReports: boolean
  /** A report was held back: once the request settles, it is the truth. */
  heard: boolean
  /** What was pending when this one started: a request the host did not take puts it back. */
  previous?: PendingSend
}

/** A send in flight, in place of `current`: reports are held until the host says the turn runs. */
export function startSend(sentAt: number, current?: PendingSend): PendingSend {
  return { token: Symbol('send'), sentAt, holdsReports: true, heard: false, ...previousOf(current) }
}

/** A resumed turn, in place of `current`: shown at once, until the host's next report of any kind. */
export function startResume(sentAt: number, current?: PendingSend): PendingSend {
  return { token: Symbol('resume'), sentAt, holdsReports: false, heard: false, ...previousOf(current) }
}

function previousOf(current: PendingSend | undefined): { previous?: PendingSend } {
  if (!current) return {}
  const { previous: _, ...rest } = current
  return { previous: rest }
}

/** What a thread shows: working while something is pending, else what the host reported. */
export function shownTurn(reported: ReportedTurn, pending: PendingSend | undefined): ReportedTurn {
  return pending ? { status: 'working', turnStartedAt: pending.sentAt } : reported
}

/** A thread as shown: its record, with the pending send's turn over the reported one. */
export function withPendingSend<T extends ReportedTurn>(record: T, pending: PendingSend | undefined): T {
  return pending ? { ...record, ...shownTurn(record, pending) } : record
}

/** A host report arrived: the pending send it ends (undefined), or the one that still holds. */
export function afterReport(pending: PendingSend | undefined, reported: ReportedTurn): PendingSend | undefined {
  if (!pending || !pending.holdsReports) return undefined
  if (reported.status === 'working' || reported.status === 'needs-you') return undefined
  return pending.heard ? pending : { ...pending, heard: true }
}

/** A host's thread list arrived: the pending sends after it, the same object when none changed. */
export function afterReports(
  pending: Readonly<Record<string, PendingSend>>,
  reports: readonly (ReportedTurn & { id: string })[]
): Readonly<Record<string, PendingSend>> {
  let next = pending
  for (const report of reports) {
    const before = next[report.id]
    if (!before) continue
    const after = afterReport(before, report)
    if (after === before) continue
    const { [report.id]: _, ...rest } = next
    next = after ? { ...rest, [report.id]: after } : rest
  }
  return next
}

/**
 * The request settled. `not-sent` (the host took no turn for it) puts back what was pending before,
 * its clock stopped, or else ends the send: the thread shows what the host last reported. Otherwise a
 * report held back while it was in flight is the truth now (the send ends); with none held, the
 * thread keeps showing working until the host's next report, and `failed` (the host could not be
 * reached) stops the shown turn clock.
 */
export function afterRequest(pending: PendingSend, outcome: 'not-sent' | 'replied' | 'failed'): PendingSend | undefined {
  if (outcome === 'not-sent') return pending.previous && { ...pending.previous, sentAt: null }
  if (pending.heard) return undefined
  return { ...pending, sentAt: outcome === 'failed' ? null : pending.sentAt, holdsReports: false }
}
