import { runResumable, type WorkflowRun } from '@zomfy/protocol'
import type { SessionRecord } from './session-registry.ts'

// When a finished helper thread is archived (docs/specs/archive-finished-helpers.md). The one place
// that decides: helper-archiver.ts gathers what is known of each thread and does what this says.

const DAY_MS = 24 * 60 * 60_000

export interface HelperFacts {
  thread: SessionRecord
  /** A turn, an ask, background work or a terminal has the thread now, or it will go on by itself. */
  busy: boolean
  /** The workflow runs it worked in (not one it only started). */
  runs: Pick<WorkflowRun, 'status' | 'interrupted' | 'endedAt' | 'currentNodeId' | 'workflow'>[]
  /** The folder it worked in no longer exists in Zomfy. */
  folderGone: boolean
  /** Nothing of its work is still to be told to the thread that launched it. */
  reported: boolean
}

/** A thread that works for another thread or a workflow, rather than one the person started. */
export function isHelper(thread: Pick<SessionRecord, 'parentId' | 'origin' | 'sideOf' | 'role'>): boolean {
  return (!!thread.parentId || thread.origin === 'workflow') && !thread.sideOf && !thread.role
}

export function archiveDue({ thread, busy, runs, folderGone, reported }: HelperFacts, now: number): boolean {
  if (!isHelper(thread) || thread.archived) return false
  // Not yet known (undefined) counts as written: when in doubt the thread is the person's.
  if (busy || thread.pinnedAt || thread.keptOpen || thread.personWrote !== false) return false
  if (runs.length > 0) return runs.every((run) => runOver(run, now))
  if (!reported) return false
  if (thread.jobDone || folderGone) return true
  return now - (thread.lastActivityAt ?? thread.createdAt) >= DAY_MS
}

/** Whether a run needs its threads no more: it ended for good, or nobody picked it up for a day. */
function runOver(run: HelperFacts['runs'][number], now: number): boolean {
  if (run.status === 'running' || run.status === 'waiting') return false
  const picksUp = runResumable(run) && (run.status === 'failed' || run.interrupted === true)
  return !picksUp || now - (run.endedAt ?? 0) >= DAY_MS
}

/** What a turn starting in a thread changes: one Zomfy archived comes back, and its new job is not done. */
export function wokenByTurn(thread: SessionRecord): Partial<SessionRecord> {
  return {
    ...(thread.autoArchived ? { archived: false, autoArchived: false } : {}),
    ...(thread.jobDone ? { jobDone: false } : {})
  }
}
