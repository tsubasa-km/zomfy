import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  folderAutomations,
  folderBots,
  folderDevices,
  folderInlineTerminal,
  folderRuns,
  folderSizes,
  folderSplits,
  folderState,
  folderTodos,
  folderWorkflows,
  migrateFolderRecord
} from './folder-record-migration.ts'

test('state.json: workspaces become folders, a parent folder keeps its id under the new name', () => {
  const state = { projects: [], 'workspaces': [{ id: 'a' }, { id: 'b', 'parentWorkspaceId': 'a' }], floatingCwd: '' }
  expect(folderState(state)).toEqual({ projects: [], floatingCwd: '', folders: [{ id: 'a' }, { id: 'b', parentFolderId: 'a' }] })
  expect(folderState({ projects: [], folders: [] })).toBeNull()
})

test('worktree-sizes.json: each size names its folder', () => {
  const stored = { sizes: { a: { 'workspaceId': 'a', path: '/a', measuredAt: 1 } } }
  expect(folderSizes(stored)).toEqual({ sizes: { a: { path: '/a', measuredAt: 1, folderId: 'a' } } })
  expect(folderSizes({ sizes: { a: { folderId: 'a' } } })).toBeNull()
  expect(folderSizes({})).toBeNull()
})

test('the files are rewritten once, their old form kept beside them; a second start changes nothing', async () => {
  const home = await mkdtemp(join(tmpdir(), 'folder-record-'))
  try {
    const old = JSON.stringify({ projects: [], 'workspaces': [{ id: 'a', 'parentWorkspaceId': 'p' }] })
    await writeFile(join(home, 'state.json'), old)
    const lines: string[] = []
    await migrateFolderRecord(home, (line) => lines.push(line))
    expect(JSON.parse(await readFile(join(home, 'state.json'), 'utf8'))).toEqual({ projects: [], folders: [{ id: 'a', parentFolderId: 'p' }] })
    expect(await readFile(join(home, 'state.json.before-folder-rename'), 'utf8')).toBe(old)
    expect(lines).toHaveLength(1)
    const after = await readFile(join(home, 'state.json'), 'utf8')
    await migrateFolderRecord(home, (line) => lines.push(line))
    expect(await readFile(join(home, 'state.json'), 'utf8')).toBe(after)
    expect(lines).toHaveLength(1)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('workflows.json: each step names its folder setting folder; workflows without one are kept as they are', () => {
  const plain = { id: 'w2', nodes: [{ id: 'n', kind: 'agent', config: { prompt: 'x' } }] }
  const stored = { p: [{ id: 'w1', nodes: [{ id: 'a', kind: 'agent', config: { prompt: 'x', 'workspace': 'main' } }, { id: 's', kind: 'start' }] }, plain] }
  const next = folderWorkflows(stored)!
  expect(next.p).toEqual([{ id: 'w1', nodes: [{ id: 'a', kind: 'agent', config: { prompt: 'x', folder: 'main' } }, { id: 's', kind: 'start' }] }, plain])
  expect((next.p as unknown[])[1]).toBe(plain)
  expect(folderWorkflows(next)).toBeNull()
})

test('workflow-runs.json: a run names its folder folderId, and its copy of the workflow is renamed too', () => {
  const runs = [{ id: 'r', 'workspaceId': 'w', workflow: { id: 'w1', nodes: [{ id: 'a', config: { 'workspace': 'run-worktree' } }] } }]
  expect(folderRuns(runs)).toEqual([{ id: 'r', folderId: 'w', workflow: { id: 'w1', nodes: [{ id: 'a', config: { folder: 'run-worktree' } }] } }])
  expect(folderRuns(folderRuns(runs)!)).toBeNull()
})

test("bots.json: a bot's home names its folder homeFolderId", () => {
  const stored = { bots: [{ id: 'b', 'homeWorkspaceId': 'w' }, { id: 'c', homeFolderId: 'x' }], accessRequests: [] }
  expect(folderBots(stored)).toEqual({ bots: [{ id: 'b', homeFolderId: 'w' }, { id: 'c', homeFolderId: 'x' }], accessRequests: [] })
  expect(folderBots(folderBots(stored)!)).toBeNull()
})

test('automations.json: automations, their agent-finished trigger and their runs name folderId', () => {
  const stored = {
    automations: [{ id: 'a', 'workspaceId': 'w', trigger: { kind: 'agent-finished', 'workspaceId': null } }, { id: 's', 'workspaceId': null, trigger: { kind: 'schedule' } }],
    runs: [{ id: 'r', 'workspaceId': 'w' }]
  }
  const next = folderAutomations(stored)!
  expect(next).toEqual({
    automations: [{ id: 'a', folderId: 'w', trigger: { kind: 'agent-finished', folderId: null } }, { id: 's', folderId: null, trigger: { kind: 'schedule' } }],
    runs: [{ id: 'r', folderId: 'w' }]
  })
  expect(folderAutomations(next)).toBeNull()
})

test("todos.json: a todo's link names its folder folderId; todos without a link are kept", () => {
  const plain = { id: 't2', text: 'y' }
  const next = folderTodos([{ id: 't', text: 'x', link: { hostId: 'local', 'workspaceId': 'w' } }, plain])!
  expect(next).toEqual([{ id: 't', text: 'x', link: { hostId: 'local', folderId: 'w' } }, plain])
  expect(next[1]).toBe(plain)
  expect(folderTodos(next)).toBeNull()
})

test("devices.json: a phone's workspaces:operate scope is folders:operate", () => {
  const stored = { version: 1, devices: [{ id: 'd', scopes: ['chats:read', 'workspaces:operate'] }] }
  const next = folderDevices(stored)!
  expect(next).toEqual({ version: 1, devices: [{ id: 'd', scopes: ['chats:read', 'folders:operate'] }] })
  expect(folderDevices(next)).toBeNull()
})

test('a saved inline terminal names its folder folderId, rewritten in its own file', async () => {
  expect(folderInlineTerminal({ info: { id: 't', folderId: 'w' }, replay: '' })).toBeNull()
  const home = await mkdtemp(join(tmpdir(), 'folder-record-'))
  try {
    await mkdir(join(home, 'inline-terminals'))
    await writeFile(join(home, 'inline-terminals', 't.json'), JSON.stringify({ info: { id: 't', 'workspaceId': 'w' }, replay: 'x' }))
    await migrateFolderRecord(home, () => undefined)
    expect(JSON.parse(await readFile(join(home, 'inline-terminals', 't.json'), 'utf8'))).toEqual({ info: { id: 't', folderId: 'w' }, replay: 'x' })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("splits.json: a split's worktrees and kept parts name folderId", () => {
  const stored = { running: [{ sessionId: 's', worktrees: [{ 'workspaceId': 'w', name: 'n' }] }], kept: [{ sessionId: 's', 'workspaceId': 'k' }], helpers: [] }
  const next = folderSplits(stored)!
  expect(next).toEqual({ running: [{ sessionId: 's', worktrees: [{ name: 'n', folderId: 'w' }] }], kept: [{ sessionId: 's', folderId: 'k' }], helpers: [] })
  expect(folderSplits(next)).toBeNull()
})
