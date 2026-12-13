// Workflow runs on the phone (docs/specs/mobile/catch-up-2026-12.md, change 7; the desktop's
// docs/specs/workflows-in-chat.md): a run's state as one mark, its steps, what the person can do with
// it, and the live runs a chat started, for the chips above its composer. No React Native imports,
// so it is tested with bun.

import { runResumable, type WorkflowRun } from '@zomfy/protocol'

/** A run's state, as its chip and sheet mark it; `retrying` is a running run waiting to try a step again. */
export type RunMark = 'running' | 'retrying' | 'waiting' | 'done' | 'failed' | 'stopped'

export function runMark(run: Pick<WorkflowRun, 'status' | 'retry'>): RunMark {
  if (run.status === 'running' && run.retry?.at != null) return 'retrying'
  return run.status
}

export const isLiveRun = (run: Pick<WorkflowRun, 'status'>): boolean => run.status === 'running' || run.status === 'waiting'

/** The runs a chat started that are still going, newest first: its composer's chips. */
export function liveRunsOf(runs: readonly WorkflowRun[], sessionId: string): WorkflowRun[] {
  return runs.filter((r) => r.originSessionId === sessionId && isLiveRun(r)).sort((a, b) => b.createdAt - a.createdAt)
}

export interface StepRow {
  id: string
  label: string
  /** null while the step runs. */
  outcome: string | null
  running: boolean
}

/** A run's steps in the order they ran; the one running now is last and marked. */
export function runSteps(run: Pick<WorkflowRun, 'steps'>): StepRow[] {
  return run.steps.map((s) => ({ id: s.id, label: s.label, outcome: s.outcome, running: s.endedAt === null }))
}

/** What the person can do with a run: answer its question, stop it, or pick it up again. */
export function runActions(run: Pick<WorkflowRun, 'status' | 'currentNodeId' | 'workflow' | 'waiting'>): { answer: boolean; stop: boolean; resume: boolean } {
  return {
    answer: run.status === 'waiting' && Boolean(run.waiting?.question),
    stop: isLiveRun(run),
    resume: runResumable(run)
  }
}

/** Runs kept by id; a newer copy of a run replaces the older, the same map when nothing changed. */
export function mergeRuns(known: Readonly<Record<string, WorkflowRun>>, runs: readonly WorkflowRun[]): Readonly<Record<string, WorkflowRun>> {
  let next: Record<string, WorkflowRun> | null = null
  for (const run of runs) {
    if (known[run.id] === run) continue
    next ??= { ...known }
    next[run.id] = run
  }
  return next ?? known
}
