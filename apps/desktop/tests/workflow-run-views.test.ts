import { describe, expect, test } from 'bun:test'
import type { Workflow, WorkflowRun } from '@zomfy/protocol'
import { isRunStatusFilter, pickRuns, runDetail, runListEntry } from '@/manager/workflow-run-views'

// docs/specs/workflows-in-chat.md

const workflow: Workflow = {
  id: 'wf-1',
  projectId: 'p-1',
  name: '移植ループ: 共通',
  nodes: [
    { id: 'start', kind: 'start', label: 'Start', x: 0, y: 0, config: {} },
    { id: 'impl', kind: 'agent', label: 'Implement', x: 1, y: 0, config: {} },
    { id: 'tests', kind: 'check', label: 'All tests', x: 2, y: 0, config: { command: 'run-all-tests.sh' } },
    { id: 'end', kind: 'end', label: 'Done', x: 3, y: 0, config: { result: 'done' } }
  ],
  edges: [],
  updatedAt: 0
}

function run(over: Partial<WorkflowRun> & Pick<WorkflowRun, 'id' | 'status' | 'createdAt'>): WorkflowRun {
  return {
    workflowId: 'wf-1',
    projectId: 'p-1',
    workflow,
    task: 'Port the next item',
    currentNodeId: 'tests',
    workspaceId: 'ws-1',
    rounds: {},
    sessionsByNode: {},
    steps: [],
    endedAt: null,
    ...over
  }
}

const MIN = 60_000

describe('pickRuns', () => {
  const runs = [
    run({ id: 'a', status: 'done', createdAt: 1 }),
    run({ id: 'b', status: 'running', createdAt: 3 }),
    run({ id: 'c', status: 'waiting', createdAt: 2, workflowId: 'wf-2' }),
    run({ id: 'd', status: 'failed', createdAt: 4 })
  ]

  test('live is running or waiting, newest first', () => {
    expect(pickRuns(runs, { status: 'live' }).map((r) => r.id)).toEqual(['b', 'c'])
  })

  test('a status and a workflow narrow it; limit caps it', () => {
    expect(pickRuns(runs, { status: 'failed' }).map((r) => r.id)).toEqual(['d'])
    expect(pickRuns(runs, { workflowId: 'wf-2' }).map((r) => r.id)).toEqual(['c'])
    expect(pickRuns(runs, { limit: 2 }).map((r) => r.id)).toEqual(['d', 'b'])
  })

  test('only known statuses pass the filter check', () => {
    expect(isRunStatusFilter('live')).toBe(true)
    expect(isRunStatusFilter('paused')).toBe(false)
  })
})

describe('runListEntry', () => {
  test('a running run gives its step, since when, its last step and its mention', () => {
    const entry = runListEntry(
      run({
        id: 'r-1',
        status: 'running',
        createdAt: 0,
        originSessionId: 'chat-1',
        steps: [
          { id: 's1', nodeId: 'impl', label: 'Implement', startedAt: 0, endedAt: 10 * MIN, outcome: 'next', summary: 'x'.repeat(500), sessionIds: ['s-impl'] },
          { id: 's2', nodeId: 'tests', label: 'All tests', startedAt: 10 * MIN, endedAt: null, outcome: null, summary: '', sessionIds: [] }
        ]
      }),
      'chat-1',
      35 * MIN
    )
    expect(entry.mention).toBe('[移植ループ: 共通](zomfy://run/r-1)')
    expect(entry.currentStep).toEqual({ label: 'All tests', startedAt: 10 * MIN, minutes: 25 })
    expect(entry.startedFromThisChat).toBe(true)
    const last = entry.lastStep as { label: string; summary: string }
    expect(last.label).toBe('Implement')
    expect(last.summary.length).toBe(400)
  })

  test('an interrupted run says it can be resumed', () => {
    const entry = runListEntry(run({ id: 'r-2', status: 'stopped', createdAt: 0, interrupted: true, endReason: 'The daemon restarted' }), 'other')
    expect(entry).toMatchObject({ currentStep: null, interrupted: true, resumable: true, endReason: 'The daemon restarted', startedFromThisChat: false })
  })
})

describe('runDetail', () => {
  const long = run({
    id: 'r-3',
    status: 'waiting',
    createdAt: 0,
    task: 'T'.repeat(3000),
    currentNodeId: 'impl',
    waiting: { question: 'Stop the old run?', reason: 'ask' },
    steps: [{ id: 's1', nodeId: 'impl', label: 'Implement', startedAt: 5, endedAt: null, outcome: null, summary: 'y'.repeat(2000), sessionIds: ['s-impl'] }]
  })

  test('gives the whole task, the workspace, the waiting question and each step with its sessions', () => {
    const detail = runDetail(long, { workspacePath: 'C:/dev/x', now: 10 })
    expect((detail.task as string).length).toBe(3000)
    expect(detail.workspace).toEqual({ workspaceId: 'ws-1', path: 'C:/dev/x' })
    expect(detail.waiting).toEqual({ reason: 'ask', question: 'Stop the old run?' })
    expect(detail.currentStepStartedAt).toBe(5)
    const [step] = detail.steps as { summary: string; sessionIds: string[] }[]
    expect(step!.sessionIds).toEqual(['s-impl'])
    expect(step!.summary.length).toBe(1500)
  })

  test('full gives whole summaries', () => {
    const [step] = runDetail(long, { full: true }).steps as { summary: string }[]
    expect(step!.summary.length).toBe(2000)
  })
})
