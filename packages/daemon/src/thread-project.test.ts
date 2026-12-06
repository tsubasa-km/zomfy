import { expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderProjects, projectOfFolder, withProjectIds } from './thread-project.ts'
import { WorkspaceManager, FLOATING_WORKSPACE_ID } from './workspace-manager.ts'

const folders = { projectIdOf: (id: string) => ({ main: 'project-a', scratch: null })[id] ?? null }

test('a thread’s project is its folder’s; no folder is No project', () => {
  expect(projectOfFolder(folders, 'main')).toBe('project-a')
  expect(projectOfFolder(folders, 'scratch')).toBeNull()
  expect(projectOfFolder(folders, null)).toBeNull()
})

test('saved records without a project get their folder’s; those that state one are kept', () => {
  type Saved = { id: string; workspaceId: string | null; projectId?: string | null }
  const stated: Saved = { id: 'b', workspaceId: 'main', projectId: null }
  const saved: Saved[] = [{ id: 'a', workspaceId: 'main' }, stated, { id: 'c', workspaceId: null }]
  const { records, migrated } = withProjectIds(saved, folders)
  expect(records).toEqual([{ id: 'a', workspaceId: 'main', projectId: 'project-a' }, { id: 'b', workspaceId: 'main', projectId: null }, { id: 'c', workspaceId: null, projectId: null }])
  expect(records[1] === stated).toBe(true)
  expect(migrated).toBe(2)
  expect(withProjectIds(records, folders).migrated).toBe(0)
})

test('a folder’s project as the host stores it: none for the floating folder, a scratch folder or an unknown one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'thread-project-'))
  try {
    const path = join(dir, 'state.json')
    const workspace = (id: string, projectId: string | null, extra = {}) => ({
      id, projectId, name: id, path: join(dir, id), branch: null, isPrimary: false, createdAt: 0, ...extra
    })
    await writeFile(path, JSON.stringify({
      projects: [{ id: 'project-a', name: 'a', path: join(dir, 'main'), kind: 'git', createdAt: 0 }],
      workspaces: [workspace('main', 'project-a', { isPrimary: true }), workspace('scratch', null, { scratch: true }), workspace('orphan', 'project-gone')]
    }))
    const manager = new WorkspaceManager(path)
    await manager.load()
    const folders = folderProjects(manager)
    expect(folders.projectIdOf('main')).toBe('project-a')
    expect(folders.projectIdOf('scratch')).toBeNull()
    expect(folders.projectIdOf(FLOATING_WORKSPACE_ID)).toBeNull()
    expect(folders.projectIdOf('gone')).toBeNull()
    expect(folders.projectIdOf('orphan')).toBeNull()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

// thread-project.scenario.ts drives the session registry, whose index lives in ZOMFY_HOME: in a process
// of its own with a temporary home, so the person's saved threads are never touched.
test('the session registry states each thread’s project, migrating saved ones once', async () => {
  const home = await mkdtemp(join(tmpdir(), 'thread-project-home-'))
  try {
    const child = Bun.spawn([process.execPath, 'test', './src/thread-project.scenario.ts'], {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, ZOMFY_HOME: home, ZOMFY_SCENARIO: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
      windowsHide: true
    })
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    if (exit !== 0) console.error(out + err)
    expect(exit).toBe(0)
    expect(err).toMatch(/\b3 pass\b/)
    expect(err).toMatch(/\b0 fail\b/)
  } finally {
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}, 60_000)
