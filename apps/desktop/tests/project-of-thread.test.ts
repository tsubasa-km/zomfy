import { expect, test } from 'bun:test'
import { projectOfThread } from '../src/features/threads/model/thread-project.ts'

// docs/refactor/plan/thread-place.md, C1: a thread's project is what its record states, on its host;
// nothing is worked out from its folder.

test('a thread belongs to the project its record states, on its host', () => {
  expect(projectOfThread({ hostId: 'local', projectId: 'p2' })).toEqual({ hostId: 'local', projectId: 'p2' })
  expect(projectOfThread({ hostId: 'wsl:Ubuntu', projectId: 'q7' })).toEqual({ hostId: 'wsl:Ubuntu', projectId: 'q7' })
})

test('a thread that states No project has none', () => {
  expect(projectOfThread({ hostId: 'local', projectId: null })).toBeNull()
})
