import { expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderProjects, projectOfFolder, withFloatingFolder, withProjectIds } from './thread-project.ts'
import { ProjectRegistry } from './project-registry'

const folders = { projectIdOf: (id: string) => ({ main: 'project-a', scratch: null })[id] ?? null }

test('a thread’s project is its folder’s; no folder is No project', () => {
  expect(projectOfFolder(folders, 'main')).toBe('project-a')
  expect(projectOfFolder(folders, 'scratch')).toBeNull()
  expect(projectOfFolder(folders, null)).toBeNull()
})

test('saved records without a project get their folder’s; those that state one are kept', () => {
  type Saved = { id: string; folderId: string | null; projectId?: string | null }
  const stated: Saved = { id: 'b', folderId: 'main', projectId: null }
  const saved: Saved[] = [{ id: 'a', folderId: 'main' }, stated, { id: 'c', folderId: null }]
  const { records, migrated } = withProjectIds(saved, folders)
  expect(records).toEqual([{ id: 'a', folderId: 'main', projectId: 'project-a' }, { id: 'b', folderId: 'main', projectId: null }, { id: 'c', folderId: null, projectId: null }])
  expect(records[1] === stated).toBe(true)
  expect(migrated).toBe(2)
  expect(withProjectIds(records, folders).migrated).toBe(0)
})

test('saved floating threads by another name move to this host’s floating folder; others are kept', () => {
  type Saved = { id: string; folderId: string | null }
  const current: Saved = { id: 'c', folderId: 'floating-host-b' }
  const saved: Saved[] = [{ id: 'a', folderId: 'floating' }, { id: 'b', folderId: 'floating-host-a' }, current, { id: 'd', folderId: 'main' }, { id: 'e', folderId: null }]
  const { records, migrated } = withFloatingFolder(saved, 'floating-host-b')
  expect(records.map((r) => r.folderId)).toEqual(['floating-host-b', 'floating-host-b', 'floating-host-b', 'main', null])
  expect(records[2] === current).toBe(true)
  expect(migrated).toBe(2)
  expect(withFloatingFolder(records, 'floating-host-b').migrated).toBe(0)
})

test('a folder’s project as the host stores it: none for the floating folder, a scratch folder or an unknown one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'thread-project-'))
  try {
    const path = join(dir, 'state.json')
    const folder = (id: string, projectId: string | null, extra = {}) => ({
      id, projectId, name: id, path: join(dir, id), branch: null, isPrimary: false, createdAt: 0, ...extra
    })
    await writeFile(path, JSON.stringify({
      projects: [{ id: 'project-a', name: 'a', path: join(dir, 'main'), kind: 'git', createdAt: 0 }],
      folders: [folder('main', 'project-a', { isPrimary: true }), folder('scratch', null, { scratch: true }), folder('orphan', 'project-gone')]
    }))
    const manager = new ProjectRegistry(path)
    await manager.load()
    const folders = folderProjects(manager)
    expect(folders.projectIdOf('main')).toBe('project-a')
    expect(folders.projectIdOf('scratch')).toBeNull()
    expect(manager.floatingFolderId).toBe(`floating-${manager.identity.id}`)
    expect((await manager.snapshot()).floatingFolderId).toBe(manager.floatingFolderId)
    expect(folders.projectIdOf(manager.floatingFolderId)).toBeNull()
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
    expect(err).toMatch(/\b4 pass\b/)
    expect(err).toMatch(/\b0 fail\b/)
  } finally {
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}, 60_000)
