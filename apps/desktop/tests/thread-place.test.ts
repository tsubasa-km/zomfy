import { expect, test } from 'bun:test'
import type { ThreadRecord } from '@/features/threads'
import { isThreadInFolder, placeOfThread, threadOfInfo } from '../src/features/threads/model/thread-place.ts'

const thread = (fields: Partial<ThreadRecord> = {}) =>
  ({ id: 't', hostId: 'wsl:Ubuntu', workspaceId: 'w1', cwd: '/work/w1', title: 't', status: 'idle', createdAt: 0, turnStartedAt: null, ...fields }) as ThreadRecord

test('a thread’s place is its host, its folder and the folder’s path', () => {
  expect(placeOfThread(thread())).toEqual({ hostId: 'wsl:Ubuntu', folderId: 'w1', path: '/work/w1' })
})

test('the same record gives the same place object; a record moved to another folder gives a new one', () => {
  const record = thread()
  const first = placeOfThread(record)
  expect(placeOfThread(record)).toBe(first)
  record.workspaceId = 'w2'
  record.cwd = '/work/w2'
  expect(placeOfThread(record)).toEqual({ hostId: 'wsl:Ubuntu', folderId: 'w2', path: '/work/w2' })
})

test('a thread is in the folder it runs in, and in no other', () => {
  expect(isThreadInFolder(thread(), 'w1')).toBe(true)
  expect(isThreadInFolder(thread(), 'w2')).toBe(false)
})

test('a host’s thread joins the window with the host it came from; an outside client’s session does not', () => {
  const info = { id: 'n', workspaceId: 'w1', cwd: '/work/w1', title: 'n', status: 'idle', createdAt: 0, turnStartedAt: null } as const
  expect(threadOfInfo('ssh:box', info)).toEqual({ ...info, hostId: 'ssh:box' })
  expect(threadOfInfo('local', { ...info, workspaceId: null })).toBeNull()
})
