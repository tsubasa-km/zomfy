import { localOnlySteps, runMention, runResumable, workflowMention, type Workflow, type WorkflowRun } from '@zomfy/protocol'

// What the harness tools tell an agent about workflow runs (docs/specs/workflows-in-chat.md): enough
// that it never reads the harness's own files, and each with the mention that names it in a reply.

export const WITHHELD = '(withheld: it holds local-only data, which may not leave for the cloud)'

export type RunStatusFilter = 'live' | WorkflowRun['status']
const STATUS_FILTERS: readonly RunStatusFilter[] = ['live', 'running', 'waiting', 'done', 'failed', 'stopped']

export function isRunStatusFilter(value: unknown): value is RunStatusFilter {
  return typeof value === 'string' && (STATUS_FILTERS as readonly string[]).includes(value)
}

const live = (run: Pick<WorkflowRun, 'status'>) => run.status === 'running' || run.status === 'waiting'

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export function workflowMentionOf(workflow: Pick<Workflow, 'id' | 'name'>): string {
  return workflowMention(workflow.name, workflow.id)
}

export function runMentionOf(run: Pick<WorkflowRun, 'id' | 'workflow'>): string {
  return runMention(run.workflow.name, run.id)
}

/** The runs a list asks for, newest first. */
export function pickRuns(
  runs: readonly WorkflowRun[],
  { status, workflowId, limit = 20 }: { status?: RunStatusFilter; workflowId?: string; limit?: number }
): WorkflowRun[] {
  return runs
    .filter((r) => !workflowId || r.workflowId === workflowId)
    .filter((r) => !status || (status === 'live' ? live(r) : r.status === status))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, Math.max(1, Math.min(50, Math.floor(limit))))
}

/** The step running or waiting now, with when it started. */
function currentStepOf(run: WorkflowRun, now: number) {
  if (!live(run)) return null
  const node = run.workflow.nodes.find((n) => n.id === run.currentNodeId)
  const open = [...run.steps].reverse().find((s) => s.nodeId === run.currentNodeId && s.endedAt === null)
  if (!node) return null
  return {
    label: node.label,
    startedAt: open?.startedAt ?? null,
    minutes: open ? Math.max(0, Math.round((now - open.startedAt) / 60_000)) : null
  }
}

/** One run in list_workflow_runs. */
export function runListEntry(run: WorkflowRun, callerSessionId: string, now = Date.now()): Record<string, unknown> {
  const held = localOnlySteps(run.workflow)
  const last = [...run.steps].reverse().find((s) => s.endedAt !== null)
  const question = run.waiting ? (run.waiting.secret ? WITHHELD : clip(run.waiting.question, 300)) : null
  return {
    runId: run.id,
    mention: runMentionOf(run),
    workflow: run.workflow.name,
    workflowId: run.workflowId,
    status: run.status,
    task: clip(run.task, 200),
    currentStep: currentStepOf(run, now),
    waitingFor: question,
    lastStep: last
      ? {
          label: last.label,
          outcome: last.outcome,
          endedAt: last.endedAt,
          summary: held.has(last.nodeId) ? WITHHELD : clip(last.summary, 400),
          error: held.has(last.nodeId) && last.error ? WITHHELD : (last.error ?? null)
        }
      : null,
    endReason: run.endReason ?? null,
    interrupted: run.interrupted === true,
    ...(run.retry?.at ? { triesAgainAt: run.retry.at } : {}),
    resumable: runResumable(run),
    startedFromThisChat: run.originSessionId === callerSessionId,
    createdAt: run.createdAt,
    endedAt: run.endedAt
  }
}

/** get_workflow_run's answer. */
export function runDetail(
  run: WorkflowRun,
  { full = false, folderPath: folderPath = null, now = Date.now() }: { full?: boolean; folderPath?: string | null; now?: number } = {}
): Record<string, unknown> {
  const held = localOnlySteps(run.workflow)
  const current = run.workflow.nodes.find((n) => n.id === run.currentNodeId)
  return {
    runId: run.id,
    mention: runMentionOf(run),
    workflow: run.workflow.name,
    workflowId: run.workflowId,
    status: run.status,
    task: run.task,
    folder: { folderId: run.folderId, path: folderPath },
    currentStep: current?.label ?? null,
    currentStepStartedAt: currentStepOf(run, now)?.startedAt ?? null,
    waitingFor: run.waiting?.secret ? WITHHELD : (run.waiting?.question ?? null),
    waiting: run.waiting ? { reason: run.waiting.reason, question: run.waiting.secret ? WITHHELD : run.waiting.question } : null,
    endReason: run.endReason ?? null,
    interrupted: run.interrupted === true,
    ...(run.retry?.at ? { triesAgainAt: run.retry.at } : {}),
    resumable: runResumable(run),
    createdAt: run.createdAt,
    endedAt: run.endedAt,
    steps: run.steps.map((s) => ({
      step: s.label,
      outcome: s.outcome,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      sessionIds: s.sessionIds,
      summary: held.has(s.nodeId) ? WITHHELD : full ? s.summary : clip(s.summary, 1500),
      error: held.has(s.nodeId) && s.error ? WITHHELD : (s.error ?? null)
    }))
  }
}
