import { describe, expect, test } from 'bun:test'
import type { WorkflowRun } from '@zomfy/protocol'
import { isLiveRun, liveRunsOf, mergeRuns, runActions, runMark, runSteps } from './workflow-runs'

const run = (id: string, extra: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id,
  workflowId: 'w',
  projectId: 'p',
  workflow: {
    id: 'w',
    projectId: 'p',
    name: 'Review',
    nodes: [
      { id: 'start', kind: 'start', label: 'Start', config: {}, x: 0, y: 0 },
      { id: 'code', kind: 'agent', label: 'Code', config: {}, x: 0, y: 0 },
      { id: 'end', kind: 'end', label: 'End', config: {}, x: 0, y: 0 }
    ],
    edges: []
  } as unknown as WorkflowRun['workflow'],
  task: 't',
  status: 'running',
  currentNodeId: 'code',
  folderId: 'f',
  rounds: {},
  sessionsByNode: {},
  steps: [],
  createdAt: 1,
  endedAt: null,
  ...extra
})

describe('workflow runs on the phone', () => {
  test('one mark per state; a run waiting to try a step again is retrying', () => {
    expect(runMark(run('a'))).toBe('running')
    expect(runMark(run('a', { retry: { nodeId: 'code', why: 'limit', limit: true, attempt: 1, at: 5, sessionIds: [] } }))).toBe('retrying')
    expect(runMark(run('a', { retry: { nodeId: 'code', why: 'x', limit: false, attempt: 1, at: null, sessionIds: [] } }))).toBe('running')
    expect(runMark(run('a', { status: 'waiting' }))).toBe('waiting')
    expect(isLiveRun(run('a', { status: 'done' }))).toBe(false)
  })

  test("a chat's live runs, newest first", () => {
    const runs = [
      run('old', { originSessionId: 's', createdAt: 1 }),
      run('new', { originSessionId: 's', createdAt: 2, status: 'waiting' }),
      run('done', { originSessionId: 's', status: 'done' }),
      run('other', { originSessionId: 'x' })
    ]
    expect(liveRunsOf(runs, 's').map((r) => r.id)).toEqual(['new', 'old'])
  })

  test('steps in order, the one running marked; what the person can do', () => {
    const steps = runSteps(
      run('a', {
        steps: [
          { id: '1', nodeId: 'code', label: 'Code', startedAt: 1, endedAt: 2, outcome: 'next', summary: '', sessionIds: [] },
          { id: '2', nodeId: 'code', label: 'Code again', startedAt: 3, endedAt: null, outcome: null, summary: '', sessionIds: [] }
        ]
      })
    )
    expect(steps.map((s) => [s.label, s.outcome, s.running])).toEqual([
      ['Code', 'next', false],
      ['Code again', null, true]
    ])
    expect(runActions(run('a', { status: 'waiting', waiting: { question: 'Ship?', reason: 'ask' } }))).toEqual({ answer: true, stop: true, resume: false })
    expect(runActions(run('a', { status: 'stopped' }))).toEqual({ answer: false, stop: false, resume: true })
    expect(runActions(run('a', { status: 'done', currentNodeId: 'end' }))).toEqual({ answer: false, stop: false, resume: false })
  })

  test('a newer copy of a run replaces the older; nothing new keeps the same map', () => {
    const a = run('a')
    const known = mergeRuns({}, [a])
    expect(mergeRuns(known, [a])).toBe(known)
    const a2 = run('a', { status: 'done' })
    expect(mergeRuns(known, [a2]).a).toBe(a2)
  })
})
