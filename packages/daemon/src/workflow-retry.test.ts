import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TurnEndMeta, Workflow, WorkflowRun, WorkflowRunRetry } from '@zomfy/protocol'
import { WorkflowEngine } from './workflow-engine.ts'
import { nextRetry, RunTimers, stepFailure, StepTurnCut } from './workflow-retry.ts'

// A step cut short for a passing reason goes on by itself, a run that really failed is handed on, and
// one nobody picked up is closed (docs/specs/workflows-recover.md). Chats, turns and timers are faked.

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

describe('what cut a step short', () => {
  const kind = (text: string) => stepFailure(new Error(text)).kind

  test('passes by itself: an agent, a connection or a provider that went', () => {
    for (const text of [
      'Claude Code was not found on this host. Install it',
      'spawn C:\\bin\\codex.exe ENOENT',
      'Claude Code process exited with code 1',
      'read ECONNRESET',
      'API Error: 529 {"type":"overloaded_error"}',
      'API Error (500): Internal server error',
      'stream disconnected before completion',
      'fetch failed'
    ])
      expect([text, kind(text)]).toEqual([text, 'passing'])
  })

  test('is real otherwise', () => {
    for (const text of ["The step's turn was cut short by another message in its chat", '"Review" ended in "x", which leads nowhere', "The run's workspace w is gone", 'prompt is too long'])
      expect([text, kind(text)]).toEqual([text, 'real'])
    expect(stepFailure(new StepTurnCut('connection error', { reason: 'error', signIn: 'claude' })).kind).toBe('real')
  })

  test('is a usage limit by what the turn reported or its words', () => {
    expect(stepFailure(new StepTurnCut('x', { reason: 'usage-limit', resetsAt: 5 }))).toEqual({ kind: 'limit', resetsAt: 5 })
    expect(kind("You've hit your usage limit.")).toBe('limit')
    expect(stepFailure(new AggregateError([new Error('read ECONNRESET')], 'All promises were rejected')).kind).toBe('passing')
  })
})

test('tries are counted by kind, spaced out, and end', () => {
  const step = { nodeId: 'n', why: 'w', sessionIds: ['c'] }
  const waits: number[] = []
  let last: WorkflowRunRetry | null = null
  while ((last = nextRetry(step, { kind: 'passing' }, last, 0))) waits.push(last.at!)
  expect(waits).toEqual([MINUTE / 2, 2 * MINUTE, 10 * MINUTE, 30 * MINUTE])
  const limited = nextRetry(step, { kind: 'limit', resetsAt: 60 * MINUTE }, null, 0)!
  expect(limited).toMatchObject({ limit: true, attempt: 0, at: 61 * MINUTE })
  expect(nextRetry(step, { kind: 'limit', resetsAt: null }, limited, 0)).toMatchObject({ attempt: 1, at: 30 * MINUTE })
  expect(nextRetry(step, { kind: 'passing' }, limited, 0)).toMatchObject({ attempt: 0 })
  expect(nextRetry(step, { kind: 'real' }, null, 0)).toBeNull()
})

const workflow: Workflow = {
  id: 'w', projectId: 'p', name: 'w', updatedAt: 0,
  nodes: [
    { id: 'start', kind: 'start', label: 'Start', x: 0, y: 0, config: {} },
    { id: 'dev', kind: 'agent', label: 'Developer', x: 1, y: 0, config: { session: 'fresh' } },
    { id: 'done', kind: 'end', label: 'Done', x: 2, y: 0, config: {} }
  ],
  edges: [
    { id: 'a', from: 'start', to: 'dev', outcome: 'next' },
    { id: 'b', from: 'dev', to: 'done', outcome: 'next' }
  ]
}

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wf-retry-'))
}, 30_000)
afterEach(() => rm(dir, { recursive: true, force: true }), 30_000)

type Turn = 'ok' | Error | { end: TurnEndMeta; why: string }

/** An engine whose step turns go as `turns` say, with time moved by hand. */
function setup(turns: Turn[], runs = new Map<string, WorkflowRun>(), chats: Record<string, object> = {}) {
  const sessions = new Map<string, Record<string, unknown>>(Object.entries(chats).map(([id, c]) => [id, { id, folderId: 'main', agent: 'claude', ...c }]))
  const prompts: { sessionId: string; text: string }[] = []
  const told: { sessionId: string; text: string; missed(): void }[] = []
  const inbox: string[] = []
  const timers = new Map<string, { at: number; fire: () => void }>()
  const fake = new (class extends RunTimers {
    override set(runId: string, at: number, fire: () => void) { timers.set(runId, { at, fire }) }
    override clear(runId: string) { timers.delete(runId) }
  })()
  const deps = {
    folders: {
      snapshot: async () => ({
        projects: [{ id: 'p', name: 'p', path: dir, kind: 'folder' }],
        folders: [{ id: 'main', projectId: 'p', name: 'p', path: dir, branch: null, isPrimary: true, createdAt: 0 }]
      }),
      folderPath: () => dir
    },
    sessions: {
      get: (id: string) => sessions.get(id),
      parentFor: () => undefined,
      update: (id: string, patch: object) => Object.assign(sessions.get(id)!, patch),
      create: (fields: object) => {
        const record = { id: `chat${sessions.size + 1}`, agent: 'claude', ...fields }
        sessions.set(record.id, record)
        return record
      }
    },
    pendingTurns: new Map(), broadcast: () => undefined, emit: async () => undefined, serveTool: () => undefined, autoApprove: new Set(), acpAgents: {},
    runStepTurn: async (sessionId: string, text: string) => {
      prompts.push({ sessionId, text })
      const turn = turns.shift() ?? 'ok'
      if (turn instanceof Error) throw turn
      const tools = { reads: [], edits: [], commands: [], skills: [], mcp: [], agents: [] }
      // A turn cut short gives no result, and a step with none would take its plain way on.
      if (turn !== 'ok') return { stopReason: 'end_turn', text: '', structured: undefined, tools, ended: turn }
      return { stopReason: 'end_turn', text: '', structured: { outcome: 'next', summary: 'done' }, tools }
    },
    tellThread: (sessionId: string, note: { text: string; missed(): void }) => void told.push({ sessionId, ...note }),
    services: { addTodo: async (text: string) => void inbox.push(text) }
  }
  const store = { all: async () => [...runs.values()], get: async (id: string) => runs.get(id) ?? null, save: async (run: WorkflowRun) => void runs.set(run.id, structuredClone(run)) }
  const engine = new WorkflowEngine(deps as never, store as never, { list: async () => [workflow] } as never, { list: async () => [] } as never, fake)
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 400; i++) { if (done()) return; await Bun.sleep(5) }
    throw new Error('it did not come to that')
  }
  return { engine, runs, prompts, told, inbox, timers, sessions, until,
    waits: () => until(() => timers.size > 0),
    ends: (id: string) => until(() => ['done', 'failed', 'stopped'].includes(runs.get(id)!.status)) }
}

const left = (extra: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 'r', workflowId: 'w', projectId: 'p', workflow, task: 't', status: 'running', currentNodeId: 'dev', folderId: 'main', rounds: {}, sessionsByNode: {},
  steps: [{ id: 's', nodeId: 'dev', label: 'Developer', startedAt: 1, endedAt: null, outcome: null, summary: '', sessionIds: ['c1'] }],
  waiting: null, createdAt: 1, endedAt: null, ...extra
})

describe('a step cut short', () => {
  test('for a passing reason goes on in its own chat, and the run finishes', async () => {
    const wf = setup([new Error('read ECONNRESET')])
    const { id } = await wf.engine.start('p', 'w', 'do it')
    await wf.waits()
    expect(wf.runs.get(id)).toMatchObject({ status: 'running', retry: { nodeId: 'dev', limit: false, attempt: 0, why: 'read ECONNRESET' } })
    wf.timers.get(id)!.fire()
    await wf.ends(id)
    const run = wf.runs.get(id)!
    expect(run).toMatchObject({ status: 'done', retry: null })
    expect(run.steps.map((s) => [s.error, s.outcome])).toEqual([['read ECONNRESET', null], [undefined, 'next']])
    // One chat, told it was cut short.
    expect(new Set(wf.prompts.map((p) => p.sessionId)).size).toBe(1)
    expect(wf.prompts[1]!.text).toStartWith('This step was cut short (read ECONNRESET)')
    expect(wf.told).toEqual([])
  })

  test('by a usage limit is no result: it waits for the reset', async () => {
    const resetsAt = Date.now() + 60 * MINUTE
    const wf = setup([{ end: { reason: 'usage-limit', resetsAt }, why: 'Usage limit reached' }])
    const { id } = await wf.engine.start('p', 'w', 'do it')
    await wf.waits()
    expect(wf.timers.get(id)!.at).toBe(resetsAt + MINUTE)
    wf.timers.get(id)!.fire()
    await wf.ends(id)
    expect(wf.runs.get(id)!.status).toBe('done')
  })

  test('again and again fails the run', async () => {
    const wf = setup(Array.from({ length: 5 }, () => new Error('fetch failed')))
    const { id } = await wf.engine.start('p', 'w', 'do it')
    for (let i = 0; i < 4; i++) {
      await wf.waits()
      const { fire } = wf.timers.get(id)!
      wf.timers.clear()
      fire()
    }
    await wf.ends(id)
    expect(wf.runs.get(id)).toMatchObject({ status: 'failed', interrupted: true })
    expect(wf.prompts).toHaveLength(5)
  })

  test('waits no longer once the run is stopped', async () => {
    const wf = setup([new Error('fetch failed')])
    const { id } = await wf.engine.start('p', 'w', 'do it')
    await wf.waits()
    await wf.engine.stop(id)
    expect(wf.timers.size).toBe(0)
    expect(wf.runs.get(id)).toMatchObject({ status: 'stopped', retry: null })
  })
})

describe('a restart of the daemon', () => {
  test('a run it cut short goes on at that step, in its chat', async () => {
    const wf = setup([], new Map([['r', left()]]), { c1: {} })
    await wf.engine.recover()
    expect(wf.runs.get('r')).toMatchObject({ status: 'running', retry: { nodeId: 'dev', sessionIds: ['c1'] } })
    wf.timers.get('r')!.fire()
    await wf.ends('r')
    expect(wf.runs.get('r')!.status).toBe('done')
    expect(wf.prompts.map((p) => p.sessionId)).toEqual(['c1'])
  })

  test('a run that was waiting keeps its time', async () => {
    const at = Date.now() + 60 * MINUTE
    const wf = setup([], new Map([['r', left({ retry: { nodeId: 'dev', why: 'limit', limit: true, attempt: 0, at, sessionIds: ['c1'] } })]]))
    await wf.engine.recover()
    expect(wf.timers.get('r')!.at).toBe(at)
  })

  test('a run that had already ended, or waits for the person, stays as it was', async () => {
    const before = [
      left({ id: 'failed', status: 'failed', interrupted: true, endedAt: Date.now() }),
      left({ id: 'interrupted', status: 'stopped', interrupted: true, endedAt: Date.now() }),
      left({ id: 'stopped', status: 'stopped', endedAt: Date.now() }),
      left({ id: 'done', status: 'done', endedAt: Date.now() }),
      left({ id: 'waiting', status: 'waiting', waiting: { question: '?', reason: 'human' } })
    ]
    const wf = setup([], new Map(before.map((r) => [r.id, structuredClone(r)])), { c1: {} })
    await wf.engine.recover()
    await wf.engine.closeForgotten()
    await Bun.sleep(20)
    expect([...wf.runs.values()]).toEqual(before)
    expect([wf.timers.size, wf.prompts, wf.told, wf.inbox]).toEqual([0, [], [], []])
  })

  test('over and over at one step fails the run; a comparison’s run ends at once', async () => {
    const tired = left({ retry: { nodeId: 'dev', why: 'restart', limit: false, attempt: 3, at: null, sessionIds: [] } })
    const wf = setup([], new Map([['r', tired], ['e', left({ id: 'e', experimentId: 'x' })]]))
    await wf.engine.recover()
    expect(wf.runs.get('r')!.status).toBe('failed')
    expect(wf.runs.get('e')!.status).toBe('stopped')
    expect(wf.runs.get('e')!.interrupted).toBeUndefined()
  })
})

describe('a run that really failed', () => {
  test('is handed to the chat that started it, with what it can do', async () => {
    const wf = setup([new Error('it broke')], new Map(), { lead: {} })
    const { id } = await wf.engine.start('p', 'w', 'do it', 'lead')
    await wf.ends(id)
    await wf.until(() => wf.told.length > 0)
    expect(wf.told[0]!.sessionId).toBe('lead')
    for (const part of ['"Developer" failed: it broke', id, 'get_workflow_run', 'resume_workflow_run']) expect(wf.told[0]!.text).toContain(part)
    expect(wf.inbox).toEqual([])
    // A chat that cannot take a turn leaves it to the Inbox.
    wf.told[0]!.missed()
    expect(wf.inbox).toEqual(['Workflow "w" failed: "Developer" failed: it broke'])
  })

  test('goes to the Inbox once when no chat started it', async () => {
    const wf = setup([new Error('it broke')])
    const { id } = await wf.engine.start('p', 'w', 'do it')
    await wf.ends(id)
    await wf.until(() => wf.inbox.length > 0)
    expect(wf.inbox).toHaveLength(1)
    expect(wf.told).toEqual([])
  })

  test('is no longer offered after a day', async () => {
    const now = Date.now()
    const failed = (id: string, endedAt: number) => left({ id, status: 'failed', interrupted: true, endedAt, steps: [] })
    const wf = setup([], new Map([['old', failed('old', now - DAY)], ['new', failed('new', now - DAY / 2)]]))
    await wf.engine.closeForgotten(now)
    expect((await wf.engine.interrupted()).map((r) => r.id)).toEqual(['new'])
    expect(wf.runs.get('old')!.status).toBe('failed')
  })
})
