import { expect, test } from 'bun:test'
import { folderStatus } from '../src/features/threads/model/status.ts'

test("a workspace shows its most pressing thread's status", () => {
  expect(folderStatus([{ status: 'idle' }, { status: 'error' }, { status: 'working' }])).toBe('working')
  expect(folderStatus([{ status: 'working' }, { status: 'needs-you' }])).toBe('needs-you')
  expect(folderStatus([{ status: 'idle' }, { status: 'error' }])).toBe('error')
  expect(folderStatus([{ status: 'idle' }])).toBe('idle')
  expect(folderStatus([])).toBe('none')
})
