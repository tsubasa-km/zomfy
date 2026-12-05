import { expect, test } from 'bun:test'
import { projectOf } from '../src/features/threads/model/thread-project.ts'

// Consumer contract (docs/refactor/plan/thread-place.md, E2): a thread from a daemon that states its
// project (E1 and later) and one from an older daemon that does not are both put in their project.

const folders = [
  { id: 'main', hostId: 'local', projectId: 'p1' },
  { id: 'scratch', hostId: 'local', projectId: null },
  { id: 'main', hostId: 'wsl:Ubuntu', projectId: 'q7' }
]

test('a thread that states its project belongs to it, on its host, whatever its folder says', () => {
  expect(projectOf({ hostId: 'local', workspaceId: 'main', projectId: 'p2' }, folders)).toEqual({ hostId: 'local', projectId: 'p2' })
  expect(projectOf({ hostId: 'local', workspaceId: 'gone', projectId: 'p1' }, [])).toEqual({ hostId: 'local', projectId: 'p1' })
})

test('a thread that states No project has none, even in a project’s folder', () => {
  expect(projectOf({ hostId: 'local', workspaceId: 'main', projectId: null }, folders)).toBeNull()
})

test('a thread from an older daemon belongs to its folder’s project, on its own host', () => {
  expect(projectOf({ hostId: 'local', workspaceId: 'main' }, folders)).toEqual({ hostId: 'local', projectId: 'p1' })
  expect(projectOf({ hostId: 'wsl:Ubuntu', workspaceId: 'main' }, folders)).toEqual({ hostId: 'wsl:Ubuntu', projectId: 'q7' })
  expect(projectOf({ hostId: 'local', workspaceId: 'scratch' }, folders)).toBeNull()
  expect(projectOf({ hostId: 'local', workspaceId: 'floating' }, folders)).toBeNull()
  expect(projectOf({ hostId: 'ssh:box', workspaceId: 'main' }, folders)).toBeNull()
})
