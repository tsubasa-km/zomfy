// The session registry states each thread's project (docs/refactor/plan/thread-place.md, E1): saved
// records are given their folder's once, with the old index kept; new and moved threads get theirs
// where the folder is set. The registry keeps its index in ZOMFY_HOME, so thread-project.test.ts runs
// this file in a process of its own with a temporary home.

import { expect, test } from 'bun:test'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const home = process.env.ZOMFY_HOME
if (!home || !process.env.ZOMFY_SCENARIO) throw new Error('Run through thread-project.test.ts, which gives it its own ZOMFY_HOME')

const { SessionRegistry } = await import('./session-registry.ts')

const FOLDERS: Record<string, string | null> = { main: 'project-a', worktree: 'project-a', other: 'project-b', scratch: null }
const folders = { projectIdOf: (id: string) => FOLDERS[id] ?? null }

const saved = (id: string, folderId: string | null, extra: Record<string, unknown> = {}) => ({
  id, 'workspaceId': folderId, cwd: '/home/person', title: id, status: 'idle', createdAt: 1, turnStartedAt: null,
  claudeSessionId: null, options: { model: null, permissionMode: 'default', effort: null }, ...extra
})

const INDEX = join(home, 'sessions', 'index.json')
const BACKUP = `${INDEX}.before-project-id`
const before = [
  saved('in-project', 'main'),
  saved('floating', 'floating'),
  saved('scratch', 'scratch'),
  saved('outside-client', null),
  saved('already-stated', 'main', { projectId: 'project-b' })
]

test('saved threads get their folder’s project once, the old index kept', async () => {
  await mkdir(join(home, 'sessions'), { recursive: true })
  await writeFile(INDEX, JSON.stringify(before))
  const sessions = new SessionRegistry(folders)
  await sessions.load()
  const projectOf = (id: string) => sessions.get(id)?.projectId
  expect(projectOf('in-project')).toBe('project-a')
  // The floating folder runs in the home folder, which may be a project's path: still No project.
  expect(projectOf('floating')).toBeNull()
  expect(projectOf('scratch')).toBeNull()
  expect(projectOf('outside-client')).toBeNull()
  expect(projectOf('already-stated')).toBe('project-b')
  expect(sessions.list().find((s) => s.id === 'in-project')?.projectId).toBe('project-a')

  await sessions.flushed()
  expect(JSON.parse(await readFile(BACKUP, 'utf8'))).toEqual(before)
  const written = JSON.parse(await readFile(INDEX, 'utf8')) as { id: string; projectId?: string | null }[]
  expect(written.map((r) => [r.id, r.projectId])).toEqual([
    ['in-project', 'project-a'], ['floating', null], ['scratch', null], ['outside-client', null], ['already-stated', 'project-b']
  ])
})

test('a later load changes nothing and keeps the first backup', async () => {
  const index = await readFile(INDEX, 'utf8')
  const sessions = new SessionRegistry(folders)
  await sessions.load()
  await sessions.flushed()
  expect(await readFile(INDEX, 'utf8')).toBe(index)
  expect(JSON.parse(await readFile(BACKUP, 'utf8'))).toEqual(before)
})

test('a new thread states its folder’s project, and a moved one takes its new folder’s', async () => {
  const sessions = new SessionRegistry(folders)
  await sessions.load()
  const thread = sessions.create({ folderId: 'worktree', cwd: '/work/worktree' })
  expect(thread.projectId).toBe('project-a')
  expect(sessions.create({ folderId: 'scratch', cwd: '/scratch' }).projectId).toBeNull()
  // A patch that names a project of its own does not win over the folder's.
  sessions.update(thread.id, { folderId: 'other', cwd: '/work/other', projectId: 'project-a' })
  expect(sessions.get(thread.id)?.projectId).toBe('project-b')
  sessions.update(thread.id, { cwd: '/work/other-moved' })
  expect(sessions.get(thread.id)?.projectId).toBe('project-b')
  await sessions.flushed()
})

test('threads saved in the old floating folder move to this host’s once, the old index kept', async () => {
  const sessions = new SessionRegistry(folders)
  await sessions.load()
  const index = await readFile(INDEX, 'utf8')
  await sessions.adoptFloatingFolder('floating-host-a')
  expect(sessions.get('floating')?.folderId).toBe('floating-host-a')
  expect(sessions.get('floating')?.projectId).toBeNull()
  expect(sessions.get('in-project')?.folderId).toBe('main')
  await sessions.flushed()
  const written = JSON.parse(await readFile(INDEX, 'utf8')) as { id: string; folderId: string | null }[]
  expect(written.find((r) => r.id === 'floating')?.folderId).toBe('floating-host-a')
  const backups = (await readdir(join(home, 'sessions'))).filter((name) => name.startsWith('index.json.before-floating-'))
  expect(backups).toHaveLength(1)
  expect(await readFile(join(home, 'sessions', backups[0]!), 'utf8')).toBe(index)
  // A later start with the same id changes nothing; after New host id they move again.
  await sessions.adoptFloatingFolder('floating-host-a')
  await sessions.adoptFloatingFolder('floating-host-b')
  expect(sessions.get('floating')?.folderId).toBe('floating-host-b')
  await sessions.flushed()
})
