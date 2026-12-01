import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatAgentId, Workflow, WorkflowNode, WorkflowRun, WorkflowUsageLimitPolicy } from '@zomfy/protocol'
import { WorkflowEngine, type WorkflowEngineOptions } from './workflow-engine.ts'
import type { WorkflowRunStore } from './workflow-run-store.ts'
import type { WorkflowStore } from './workflow-store.ts'
import type { WorkflowAgentStore } from './workflow-agent-store.ts'

// A step whose agent hits its usage limit (docs/specs/workflow-usage-limits.md): the run waits and
// resumes, switches to the fallback agent, stops, or skips the step, as its policy says. The agents
// are fakes: each turn's answer is scripted per agent.

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wf-limit-'))
}, 30_000)
afterEach(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
}, 30_000)

interface Turn {
  sessionId: string
  agent: ChatAgentId
  text: string
}

/** A fake agent's answer to a turn: a verdict, or a usage limit resetting in `resetsIn` ms. */
type Answer = { outcome: string; summary: string } | { limit: number | null; said?: string }

interface Session {
  id: string
  agent?: ChatAgentId
  workspaceId: string
}

function harness(workflow: Workflow, script: (turn: Turn, index: number) => Answer, options: WorkflowEngineOptions = {}, runs = new Map<string, WorkflowRun>()) {
  const sessions = new Map<string, Session>()
  const turns: Turn[] = []
  const runStore = {
    all: async () => [...runs.values()].map((r) => structuredClone(r)),
    get: async (id: string) => (runs.has(id) ? structuredClone(runs.get(id)!) : null),
    save: async (run: WorkflowRun) => void runs.set(run.id, structuredClone(run))
  }
  const deps = {
    workspaces: {
      snapshot: async () => ({
        projects: [{ id: 'p', name: 'p', path: dir, kind: 'folder' }],
        workspaces: [{ id: 'main', projectId: 'p', name: 'p', path: dir, branch: null, isPrimary: true, createdAt: 0 }]
      }),
      workspacePath: () => dir
    },
    sessions: {
      get: (id: string) => sessions.get(id),
      create: (record: { workspaceId: string; agent?: ChatAgentId }) => {
        const session = { id: `s${sessions.size + 1}`, workspaceId: record.workspaceId, ...(record.agent ? { agent: record.agent } : {}) }
        sessions.set(session.id, session)
        return session
      },
      update: () => undefined,
      parentFor: () => undefined
    },
    pendingTurns: new Map(),
    broadcast: () => undefined,
    runStepTurn: async (sessionId: string, text: string) => {
      const turn = { sessionId, agent: sessions.get(sessionId)?.agent ?? 'claude', text }
      turns.push(turn)
      const answer = script(turn, turns.length - 1)
      const tools = { reads: [], edits: [], commands: [], skills: [], mcp: [], agents: [] }
      if ('limit' in answer) {
        return { stopReason: 'end_turn', text: answer.said ?? '', structured: undefined, tools, limit: { resetsAt: answer.limit === null ? null : Date.now() + answer.limit } }
      }
      return { stopReason: 'end_turn', text: JSON.stringify(answer), structured: answer, tools }
    },
    emit: async () => undefined,
    serveTool: () => undefined,
    autoApprove: new Set(),
    acpAgents: {}
  }
  const engine = new WorkflowEngine(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the engine uses only the fields faked above.
    deps as unknown as ConstructorParameters<typeof WorkflowEngine>[0],
    runStore as unknown as WorkflowRunStore,
    { list: async () => [workflow] } as unknown as WorkflowStore,
    { list: async () => [] } as unknown as WorkflowAgentStore,
    { resetGraceMs: 50, startupDelayMs: 0, ...options }
  )
  return { engine, runs, turns, sessions }
}

function flow(step: WorkflowNode, onUsageLimit?: WorkflowUsageLimitPolicy): Workflow {
  return {
    id: 'w',
    projectId: 'p',
    name: 'w',
    nodes: [
      { id: 'start', kind: 'start', label: 'Start', x: 0, y: 0, config: {} },
      step,
      { id: 'done', kind: 'end', label: 'Done', x: 200, y: 0, config: {} }
    ],
    edges: [
      { id: 'a', from: 'start', to: step.id, outcome: 'next' },
      { id: 'b', from: step.id, to: 'done', outcome: step.kind === 'review' ? 'approve' : 'next' },
      ...(step.kind === 'review' ? [{ id: 'c', from: step.id, to: 'done', outcome: 'changes' }] : [])
    ],
    ...(onUsageLimit ? { onUsageLimit } : {}),
    updatedAt: 0
  }
}

const dev: WorkflowNode = { id: 'dev', kind: 'agent', label: 'Developer', x: 100, y: 0, config: {} }
const review: WorkflowNode = { id: 'rev', kind: 'review', label: 'Review', x: 100, y: 0, config: {} }

async function settled(engine: WorkflowEngine, runId: string): Promise<WorkflowRun> {
  return Promise.race([engine.ended(runId), Bun.sleep(10_000).then(() => Promise.reject(new Error('the run did not end')))])
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i++) await Bun.sleep(10)
  expect(check()).toBe(true)
}

test('wait: the run pauses at the reset and carries on in the chat that was cut short', async () => {
  const { engine, runs, turns } = harness(flow(dev, { action: 'wait' }), (_turn, i) =>
    i === 0 ? { limit: 200, said: 'Half done' } : { outcome: 'next', summary: 'Built it' }
  )
  const started = Date.now()
  const run = await engine.start('p', 'w', 'build it')
  await until(() => !!runs.get(run.id)?.usageLimit)
  const waiting = runs.get(run.id)!
  expect(waiting.status).toBe('running')
  expect(waiting.usageLimit).toMatchObject({ nodeId: 'dev', agent: 'claude', attempt: 0, sessionIds: ['s1'] })
  expect(waiting.usageLimit!.resumeAt).toBe(waiting.usageLimit!.resetsAt! + 50)
  expect(waiting.usageLimit!.resetsAt!).toBeGreaterThanOrEqual(started + 200)
  expect(waiting.steps[0]).toMatchObject({ limit: { agent: 'claude' }, summary: 'Half done' })

  const done = await settled(engine, run.id)
  expect(done.status).toBe('done')
  expect(done.usageLimit).toBeNull()
  expect(Date.now() - started).toBeGreaterThanOrEqual(250)
  // The same chat, told to carry on.
  expect(turns.map((t) => t.sessionId)).toEqual(['s1', 's1'])
  expect(turns[1]!.text).toStartWith('Your usage limit has reset')
  expect(done.steps.map((s) => s.outcome)).toEqual([null, 'next'])
})

test('wait is the default, and the host default applies to a workflow that sets none', async () => {
  const waits = harness(flow(dev), (_t, i) => (i === 0 ? { limit: 60_000 } : { outcome: 'next', summary: 'ok' }))
  const run = await waits.engine.start('p', 'w', 'x')
  await until(() => !!waits.runs.get(run.id)?.usageLimit)
  await waits.engine.stop(run.id)

  const stops = harness(flow(dev), () => ({ limit: 60_000 }), { hostDefault: async () => ({ action: 'stop' }) })
  const stopped = await settled(stops.engine, (await stops.engine.start('p', 'w', 'x')).id)
  expect(stopped.status).toBe('stopped')
  expect(stopped.workflow.onUsageLimit).toEqual({ action: 'stop' })
})

test('switch: the step runs again at once on the fallback agent, told what happened', async () => {
  const { engine, turns, sessions } = harness(flow(dev, { action: 'switch', fallback: { agent: 'codex' } }), (turn) =>
    turn.agent === 'claude' ? { limit: 60 * 60_000, said: 'Wrote the parser' } : { outcome: 'next', summary: 'Finished on Codex' }
  )
  const done = await settled(engine, (await engine.start('p', 'w', 'build it')).id)
  expect(done.status).toBe('done')
  expect(turns.map((t) => t.agent)).toEqual(['claude', 'codex'])
  expect(turns[1]!.text).toContain('taking over this step from Claude')
  expect(turns[1]!.text).toContain('Wrote the parser')
  expect(sessions.get(turns[1]!.sessionId)?.agent).toBe('codex')
  expect(done.steps).toHaveLength(2)
  expect(done.steps[0]).toMatchObject({ limit: { agent: 'claude' }, outcome: null })
  expect(done.steps[1]).toMatchObject({ fallback: { from: 'claude', to: 'codex' }, outcome: 'next', summary: 'Finished on Codex' })
})

test('switch: a fallback that hits its own limit waits for the earlier reset', async () => {
  const { engine, runs } = harness(flow(dev, { action: 'switch', fallback: { agent: 'codex' } }), (turn) =>
    turn.agent === 'claude' ? { limit: 60 * 60_000 } : { limit: 30 * 60_000 }
  )
  const run = await engine.start('p', 'w', 'x')
  await until(() => !!runs.get(run.id)?.usageLimit)
  const limit = runs.get(run.id)!.usageLimit!
  expect(limit.agent).toBe('codex')
  expect(limit.resetsAt! - Date.now()).toBeLessThan(31 * 60_000)
  await engine.stop(run.id)
})

test('stop: the run stops, interrupted, and can be resumed', async () => {
  const { engine } = harness(flow(dev, { action: 'stop' }), () => ({ limit: 60_000 }))
  const stopped = await settled(engine, (await engine.start('p', 'w', 'x')).id)
  expect(stopped.status).toBe('stopped')
  expect(stopped.interrupted).toBe(true)
  expect(stopped.endReason).toContain("hit Claude's usage limit")
  expect(stopped.steps[0]).toMatchObject({ limit: { agent: 'claude' }, error: 'Claude hit its usage limit' })
  expect((await engine.interrupted()).map((r) => r.id)).toEqual([stopped.id])
})

test('skip: the step takes its "next" edge and the run goes on', async () => {
  const { engine } = harness(flow(dev, { action: 'skip' }), () => ({ limit: 60_000 }))
  const done = await settled(engine, (await engine.start('p', 'w', 'x')).id)
  expect(done.status).toBe('done')
  expect(done.steps[0]).toMatchObject({ outcome: 'next', limit: { agent: 'claude' } })
  expect(done.steps[0]!.summary).toStartWith('Skipped: Claude hit its usage limit')
})

test('skip: a review cannot be skipped, so it waits', async () => {
  const { engine, runs } = harness(flow(review, { action: 'skip' }), () => ({ limit: 60_000 }))
  const run = await engine.start('p', 'w', 'x')
  await until(() => !!runs.get(run.id)?.usageLimit)
  expect(runs.get(run.id)!.status).toBe('running')
  const stopped = await engine.stop(run.id)
  expect(stopped.status).toBe('stopped')
  expect(stopped.usageLimit).toBeNull()
})

test('a run waiting on a limit outlives the daemon: a new engine resumes it', async () => {
  const runs = new Map<string, WorkflowRun>()
  const first = harness(flow(dev, { action: 'wait' }), () => ({ limit: 60 * 60_000 }), {}, runs)
  const run = await first.engine.start('p', 'w', 'x')
  await until(() => !!runs.get(run.id)?.usageLimit)
  // The daemon goes away; its schedule is saved with the run. Make it due now.
  const saved = runs.get(run.id)!
  runs.set(run.id, { ...saved, usageLimit: { ...saved.usageLimit!, resumeAt: Date.now() } })

  const second = harness(flow(dev, { action: 'wait' }), () => ({ outcome: 'next', summary: 'ok' }), {}, runs)
  // The chat it carries on in is the new daemon's too.
  second.sessions.set('s1', { id: 's1', workspaceId: 'main' })
  await second.engine.recover()
  const done = await settled(second.engine, run.id)
  expect(done.status).toBe('done')
  expect(second.turns.map((t) => t.sessionId)).toEqual(['s1'])
})

test('a limit with no reset time retries with backoff', async () => {
  const { engine, runs } = harness(flow(dev, { action: 'wait' }), () => ({ limit: null }))
  const run = await engine.start('p', 'w', 'x')
  await until(() => !!runs.get(run.id)?.usageLimit)
  const limit = runs.get(run.id)!.usageLimit!
  expect(limit.resetsAt).toBeNull()
  expect(limit.resumeAt - Date.now()).toBeGreaterThan(14 * 60_000)
  await engine.stop(run.id)
})
