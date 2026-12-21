import { describe, expect, test } from 'bun:test'
import type * as acp from '@agentclientprotocol/sdk'
import { CHAT_META, PROMPT_ORIGIN_META, type WorkflowRun } from '@zomfy/protocol'
import { archiveDue, wokenByTurn, type HelperFacts } from './helper-archive.ts'
import { HelperArchiver } from './helper-archiver.ts'
import { DEFAULT_SESSION_OPTIONS, type SessionRecord } from './session-registry.ts'

const HOUR = 60 * 60_000
const NOW = 100 * 24 * HOUR
const thread = (extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id: 'helper', folderId: 'f', cwd: '/f', projectId: 'p', title: 'helper', status: 'idle', createdAt: 0, turnStartedAt: null, claudeSessionId: null,
  agent: 'claude', options: DEFAULT_SESSION_OPTIONS, parentId: 'lead', personWrote: false, lastActivityAt: NOW - 25 * HOUR, ...extra
})
const run = (extra: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 'r', workflowId: 'w', projectId: 'p', task: 't', status: 'done', currentNodeId: 'n', folderId: 'f', rounds: {}, sessionsByNode: {}, steps: [],
  createdAt: 0, endedAt: NOW - HOUR,
  workflow: { id: 'w', projectId: 'p', name: 'w', nodes: [{ id: 'n', kind: 'agent', label: 'n', config: {} }, { id: 'e', kind: 'end', label: 'e', config: {} }], edges: [] } as unknown as WorkflowRun['workflow'],
  ...extra
})
const due = (extra: Partial<SessionRecord> = {}, facts: Partial<Omit<HelperFacts, 'thread'>> = {}) =>
  archiveDue({ thread: thread(extra), busy: false, runs: [], folderGone: false, reported: true, ...facts }, NOW)
const justNow = { lastActivityAt: NOW - HOUR }

describe('a thread another thread started', () => {
  test('goes after a day without a turn', () => {
    expect(due()).toBe(true)
    expect(due({ lastActivityAt: NOW - 23 * HOUR })).toBe(false)
    expect(due({ lastActivityAt: undefined, createdAt: NOW - HOUR })).toBe(false)
  })

  test('goes at once when its job is visibly over', () => {
    expect(due({ ...justNow, jobDone: true })).toBe(true)
    expect(due(justNow, { folderGone: true })).toBe(true)
  })

  test('stays until its launcher has been told', () => {
    expect(due({}, { reported: false })).toBe(false)
    expect(due({ jobDone: true }, { reported: false })).toBe(false)
  })
})

describe("a workflow run's thread", () => {
  const step = (r: Partial<WorkflowRun>) => due({ ...justNow, origin: 'workflow' }, { runs: [run(r)] })

  test('goes when the run ends done, stopped, or failed at its End', () => {
    expect(step({ status: 'done' })).toBe(true)
    expect(step({ status: 'stopped' })).toBe(true)
    expect(step({ status: 'failed', currentNodeId: 'e' })).toBe(true)
  })

  test('stays while the run goes on or waits, however long', () => {
    expect(due({ origin: 'workflow' }, { runs: [run({ status: 'running', endedAt: null })] })).toBe(false)
    expect(due({ origin: 'workflow' }, { runs: [run({ status: 'waiting', endedAt: null })] })).toBe(false)
  })

  test('stays a day after a failure or an interruption that can be picked up', () => {
    expect(step({ status: 'failed', interrupted: true })).toBe(false)
    expect(step({ status: 'stopped', interrupted: true })).toBe(false)
    expect(step({ status: 'failed', interrupted: true, endedAt: NOW - 25 * HOUR })).toBe(true)
  })

  test('stays while any run it worked in needs it', () => {
    expect(due({}, { runs: [run(), run({ status: 'running' })] })).toBe(false)
  })

  test('whose run is no longer kept goes after a day', () => {
    expect(due({ origin: 'workflow', parentId: undefined })).toBe(true)
    expect(due({ origin: 'workflow', ...justNow })).toBe(false)
  })
})

test('never: busy, pinned, written in or brought back by the person, or not a helper', () => {
  expect(due({}, { busy: true })).toBe(false)
  expect(due({ pinnedAt: 1 })).toBe(false)
  expect(due({ personWrote: true })).toBe(false)
  expect(due({ personWrote: undefined })).toBe(false)
  expect(due({ keptOpen: true })).toBe(false)
  expect(due({ parentId: undefined })).toBe(false)
  expect(due({ parentId: undefined, origin: 'master' })).toBe(false)
  expect(due({ sideOf: 'lead' })).toBe(false)
  expect(due({ role: 'manager' })).toBe(false)
  // And the same holds for a run's thread.
  expect(due({ personWrote: true }, { runs: [run()] })).toBe(false)
})

test('a turn brings back a thread Zomfy archived, not one the person did', () => {
  expect(wokenByTurn(thread({ archived: true, autoArchived: true, jobDone: true }))).toEqual({ archived: false, autoArchived: false, jobDone: false })
  expect(wokenByTurn(thread({ archived: true }))).toEqual({})
})

describe('the sweep', () => {
  const said = (text: string, meta?: Record<string, unknown>) =>
    ({ sessionUpdate: 'user_message_chunk', messageId: crypto.randomUUID(), content: { type: 'text', text }, ...(meta ? { _meta: meta } : {}) }) as acp.SessionUpdate
  const sent = (text: string) =>
    ({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'Harness: send prompt', rawInput: { sessionId: 'x', text }, _meta: { [CHAT_META.toolName]: 'mcp__harness__send_prompt' } }) as acp.SessionUpdate

  function archiver(threads: SessionRecord[], transcripts: Record<string, acp.SessionUpdate[]> = {}, runs: WorkflowRun[] = [], busy: string[] = []) {
    const byId = new Map(threads.map((t) => [t.id, t]))
    let saves = 0
    const sweeper = new HelperArchiver({
      sessions: {
        all: () => [...byId.values()],
        get: (id) => byId.get(id),
        updateAll: (ids, patch) => {
          if (ids.length > 0) saves++
          for (const id of ids) Object.assign(byId.get(id)!, patch)
        },
        transcript: async (id) => transcripts[id] ?? []
      },
      runs: async () => runs,
      folderExists: () => true,
      busy: (id) => busy.includes(id),
      reportPending: () => false,
      log: () => undefined,
      now: () => NOW
    })
    return { sweep: () => sweeper.sweep(), byId, saves: () => saves }
  }

  test('archives every finished helper in one save and marks them as its own doing', async () => {
    const a = archiver([thread({ id: 'lead', parentId: undefined }), thread({ id: 'a' }), thread({ id: 'b' }), thread({ id: 'c' })], {}, [], ['c'])
    expect(await a.sweep()).toEqual(['a', 'b'])
    expect(a.byId.get('a')).toMatchObject({ archived: true, autoArchived: true })
    expect(a.saves()).toBe(1)
    expect(await a.sweep()).toEqual([])
  })

  test('leaves one that goes on by itself', async () => {
    const a = archiver([
      thread({ id: 'tasks', background: { tasks: ['bun test'], wakeUps: [] } }),
      thread({ id: 'wake', background: { tasks: [], wakeUps: [{ id: 'w', at: NOW + HOUR, recurring: false, prompt: '' }] } }),
      thread({ id: 'resumes', autoResume: {} as SessionRecord['autoResume'] }),
      thread({ id: 'asks', status: 'needs-you' })
    ])
    expect(await a.sweep()).toEqual([])
  })

  test('the thread a run was started from is not one of the run’s', async () => {
    const own = run({ originSessionId: 'starter', steps: [{ sessionIds: ['starter', 'step'] }] as WorkflowRun['steps'] })
    const a = archiver([thread({ id: 'starter', ...justNow }), thread({ id: 'step', ...justNow })], {}, [own])
    expect(await a.sweep()).toEqual(['step'])
  })

  test('a thread from before the daemon noted who wrote in it is read once: what no agent sent is the person’s', async () => {
    const old = (id: string) => thread({ id, personWrote: undefined })
    const a = archiver([thread({ id: 'lead', parentId: undefined }), old('prompted'), old('sibling'), old('marked'), old('person')], {
      lead: [sent('do it\n')],
      sibling: [sent('from a sibling')],
      prompted: [said('do it'), said('from a sibling'), said('<task-notification>done</task-notification>')],
      marked: [said('step', { [PROMPT_ORIGIN_META]: { kind: 'step-task', workflow: 'w', step: 's' } })],
      person: [said('do it'), said('and this too, please')]
    })
    expect(await a.sweep()).toEqual(['prompted', 'sibling', 'marked'])
    expect(a.byId.get('person')!.personWrote).toBe(true)
    expect(a.byId.get('prompted')!.personWrote).toBe(false)
  })
})
