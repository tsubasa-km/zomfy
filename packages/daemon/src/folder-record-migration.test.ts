import { expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderRuns, folderSizes, folderState, folderWorkflows, migrateFolderRecord } from './folder-record-migration.ts'

test('state.json: workspaces become folders, a parent folder keeps its id under the new name', () => {
  const state = { projects: [], workspaces: [{ id: 'a' }, { id: 'b', parentWorkspaceId: 'a' }], floatingCwd: '' }
  expect(folderState(state)).toEqual({ projects: [], floatingCwd: '', folders: [{ id: 'a' }, { id: 'b', parentFolderId: 'a' }] })
  expect(folderState({ projects: [], folders: [] })).toBeNull()
})

test('worktree-sizes.json: each size names its folder', () => {
  const stored = { sizes: { a: { workspaceId: 'a', path: '/a', measuredAt: 1 } } }
  expect(folderSizes(stored)).toEqual({ sizes: { a: { path: '/a', measuredAt: 1, folderId: 'a' } } })
  expect(folderSizes({ sizes: { a: { folderId: 'a' } } })).toBeNull()
  expect(folderSizes({})).toBeNull()
})

test('the files are rewritten once, their old form kept beside them; a second start changes nothing', async () => {
  const home = await mkdtemp(join(tmpdir(), 'folder-record-'))
  try {
    const old = JSON.stringify({ projects: [], workspaces: [{ id: 'a', parentWorkspaceId: 'p' }] })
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
  const stored = { p: [{ id: 'w1', nodes: [{ id: 'a', kind: 'agent', config: { prompt: 'x', workspace: 'main' } }, { id: 's', kind: 'start' }] }, plain] }
  const next = folderWorkflows(stored)!
  expect(next.p).toEqual([{ id: 'w1', nodes: [{ id: 'a', kind: 'agent', config: { prompt: 'x', folder: 'main' } }, { id: 's', kind: 'start' }] }, plain])
  expect((next.p as unknown[])[1]).toBe(plain)
  expect(folderWorkflows(next)).toBeNull()
})

test('workflow-runs.json: a run names its folder folderId, and its copy of the workflow is renamed too', () => {
  const runs = [{ id: 'r', workspaceId: 'w', workflow: { id: 'w1', nodes: [{ id: 'a', config: { workspace: 'run-worktree' } }] } }]
  expect(folderRuns(runs)).toEqual([{ id: 'r', folderId: 'w', workflow: { id: 'w1', nodes: [{ id: 'a', config: { folder: 'run-worktree' } }] } }])
  expect(folderRuns(folderRuns(runs)!)).toBeNull()
})
