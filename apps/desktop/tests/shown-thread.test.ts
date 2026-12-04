import { expect, test } from 'bun:test'
import { startSend } from '../src/lib/pending-send.ts'
import { hasOpenApproval, shownThread } from '../src/lib/shown-thread.ts'
import type { ThreadItem } from '../src/features/threads/model/types.ts'

const ask = (chosen: string | null): ThreadItem => ({ kind: 'permission', requestId: 'r', title: 'rm', options: [], chosen })
const idle = { status: 'idle' as const, turnStartedAt: null, items: [] as ThreadItem[] }

test('an unanswered approval makes the thread need you', () => {
  expect(hasOpenApproval([ask(null)])).toBe(true)
  expect(shownThread({ ...idle, status: 'working', turnStartedAt: 5, items: [ask(null)] }, undefined)).toMatchObject({ status: 'needs-you', turnStartedAt: 5 })
})

test('an answered approval leaves the host report as it is', () => {
  expect(hasOpenApproval([ask('allow')])).toBe(false)
  const record = { ...idle, status: 'working' as const, items: [ask('allow')] }
  expect(shownThread(record, undefined)).toBe(record)
})

test('an approval wins over a pending send, which keeps its clock', () => {
  expect(shownThread({ ...idle, items: [ask(null)] }, startSend(100))).toMatchObject({ status: 'needs-you', turnStartedAt: 100 })
  expect(shownThread(idle, startSend(100))).toMatchObject({ status: 'working', turnStartedAt: 100 })
})

test('a thread the host already reports as needing you is returned as is', () => {
  const record = { ...idle, status: 'needs-you' as const, items: [ask(null)] }
  expect(shownThread(record, undefined)).toBe(record)
})
