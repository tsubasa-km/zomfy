import { expect, test } from 'bun:test'
import { workspaceStatus } from '../src/features/threads/model/status.ts'

test("a workspace shows its most pressing thread's status", () => {
  expect(workspaceStatus([{ status: 'idle' }, { status: 'error' }, { status: 'working' }])).toBe('working')
  expect(workspaceStatus([{ status: 'working' }, { status: 'needs-you' }])).toBe('needs-you')
  expect(workspaceStatus([{ status: 'idle' }, { status: 'error' }])).toBe('error')
  expect(workspaceStatus([{ status: 'idle' }])).toBe('idle')
  expect(workspaceStatus([])).toBe('none')
})
