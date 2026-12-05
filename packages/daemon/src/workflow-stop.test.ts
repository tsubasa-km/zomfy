import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Workflow, WorkflowRun } from '@zomfy/protocol'
import { WorkflowEngine } from './workflow-engine.ts'
import type { WorkflowRunStore } from './workflow-run-store.ts'
import type { WorkflowStore } from './workflow-store.ts'
import type { WorkflowAgentStore } from './workflow-agent-store.ts'

// Stop reaches a running check: its command process ends and its step is closed as stopped.

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wf-stop-'))
}, 30_000)
afterEach(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
}, 30_000)

function engine(workflow: Workflow) {
  const runs = new Map<string, WorkflowRun>()
  const runStore = {
    all: async () => [...runs.values()],
    get: async (id: string) => runs.get(id) ?? null,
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
    sessions: { get: () => undefined },
    pendingTurns: new Map(),
    broadcast: () => undefined,
    runStepTurn: async () => {
      throw new Error('no agents in this test')
    },
    emit: async () => undefined,
    serveTool: () => undefined,
    autoApprove: new Set(),
    acpAgents: {}
  }
  return {
    runs,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the engine uses only the fields faked above.
    engine: new WorkflowEngine(
      deps as unknown as ConstructorParameters<typeof WorkflowEngine>[0],
      runStore as unknown as WorkflowRunStore,
      { list: async () => [workflow] } as unknown as WorkflowStore,
      { list: async () => [] } as unknown as WorkflowAgentStore
    )
  }
}

/** Whether a process of that id still runs (signal 0 only asks). */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('Stop kills a running check command and closes its step', async () => {
  const started = join(dir, 'started')
  const marker = join(dir, 'marker')
  // Says it has started (with its process id), then writes the marker after 10 s unless it is killed first.
  const script = `require("fs").writeFileSync(${JSON.stringify(started)}, String(process.pid)); await Bun.sleep(10000); await Bun.write(${JSON.stringify(marker)}, "x")`
  const command = `"${process.execPath}" -e ${process.platform === 'win32' ? `"${script.replace(/"/g, '\\"')}"` : `'${script}'`}`
  const workflow: Workflow = {
    id: 'w',
    projectId: 'p',
    name: 'w',
    nodes: [
      { id: 'start', kind: 'start', label: 'Start', x: 0, y: 0, config: {} },
      { id: 'tests', kind: 'check', label: 'Tests', x: 100, y: 0, config: { command } },
      { id: 'done', kind: 'end', label: 'Done', x: 200, y: 0, config: {} }
    ],
    edges: [
      { id: 'a', from: 'start', to: 'tests', outcome: 'next' },
      { id: 'b', from: 'tests', to: 'done', outcome: 'pass' },
      { id: 'c', from: 'tests', to: 'done', outcome: 'fail' }
    ],
    updatedAt: 0
  }
  const { engine: wf, runs } = engine(workflow)
  const run = await wf.start('p', 'w', 'stop it')
  // However long the command takes to start; the test's timeout bounds the wait.
  while (!existsSync(started) || readFileSync(started, 'utf8') === '') await Bun.sleep(20)
  const pid = Number(readFileSync(started, 'utf8'))
  expect(runs.get(run.id)?.steps.at(-1)?.endedAt).toBeNull()

  const stopped = await wf.stop(run.id)
  expect(stopped.status).toBe('stopped')
  expect(stopped.steps.every((s) => s.endedAt !== null)).toBe(true)
  expect(stopped.steps.at(-1)?.error).toBe('Stopped')

  // The command's process itself is gone: killed, not left to finish its work.
  while (alive(pid)) await Bun.sleep(20)
  expect(existsSync(marker)).toBe(false)
  expect(runs.get(run.id)?.status).toBe('stopped')
}, 15_000)
