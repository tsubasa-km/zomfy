import { expect, test } from 'bun:test'
import { afterReport, afterReports, afterRequest, shownTurn, startResume, startSend, withPendingSend } from '../src/lib/pending-send.ts'

const idle = { status: 'idle' as const, turnStartedAt: null }
const running = { status: 'working' as const, turnStartedAt: 120 }

test('a host report from before it took the prompt does not end the turn that is starting', () => {
  const pending = afterReport(startSend(100), idle)
  // Shown as idle, Stop would turn back into Send and the queue would send its next message.
  expect(pending).toMatchObject({ sentAt: 100, holdsReports: true, heard: true })
  expect(shownTurn(idle, pending)).toEqual({ status: 'working', turnStartedAt: 100 })
})

test('the host reporting the turn takes over', () => {
  expect(afterReport(startSend(100), running)).toBeUndefined()
  expect(afterReport(startSend(100), { status: 'needs-you', turnStartedAt: 120 })).toBeUndefined()
  expect(shownTurn(running, undefined)).toEqual(running)
})

test('a turn that ended before any report showed it running applies when its request settles', () => {
  const held = afterReport(startSend(100), { status: 'error', turnStartedAt: null })!
  expect(afterRequest(held, 'replied')).toBeUndefined()
  expect(afterRequest(held, 'failed')).toBeUndefined()
})

test('a request that settles before any report keeps showing working until the next report', () => {
  const settled = afterRequest(startSend(100), 'replied')
  expect(settled).toMatchObject({ sentAt: 100, holdsReports: false, heard: false })
  expect(shownTurn(idle, settled)).toEqual({ status: 'working', turnStartedAt: 100 })
  expect(afterReport(settled, idle)).toBeUndefined()
})

test('a request that failed to reach the host stops the shown clock', () => {
  expect(shownTurn(idle, afterRequest(startSend(100), 'failed'))).toEqual({ status: 'working', turnStartedAt: null })
})

test('a prompt the host did not take ends the send, held report or not', () => {
  expect(afterRequest(startSend(100), 'not-sent')).toBeUndefined()
  expect(afterRequest(afterReport(startSend(100), idle)!, 'not-sent')).toBeUndefined()
})

test('a resume shows working until the host reports anything', () => {
  const resume = startResume(100)
  expect(shownTurn(idle, resume)).toEqual({ status: 'working', turnStartedAt: 100 })
  expect(afterReport(resume, idle)).toBeUndefined()
})

test('nothing pending shows the report as is', () => {
  expect(shownTurn(idle, undefined)).toEqual(idle)
  expect(afterReport(undefined, idle)).toBeUndefined()
})

test('a send keeps its token through reports and settling, and a later send has another', () => {
  const send = startSend(100)
  expect(afterReport(send, idle)!.token).toBe(send.token)
  expect(afterRequest(send, 'replied')!.token).toBe(send.token)
  expect(startSend(100).token).not.toBe(send.token)
})

test('a thread shows the pending turn over its record', () => {
  const record = { id: 'chat', status: 'idle' as const, turnStartedAt: null }
  expect(withPendingSend(record, undefined)).toBe(record)
  expect(withPendingSend(record, startSend(100))).toEqual({ id: 'chat', status: 'working', turnStartedAt: 100 })
})

test('a request the host did not take puts back what was pending before, its clock stopped', () => {
  const first = startResume(100)
  const second = startResume(200, first)
  expect(afterRequest(second, 'not-sent')).toMatchObject({ token: first.token, sentAt: null, holdsReports: false })
  expect(shownTurn(idle, afterRequest(second, 'not-sent'))).toEqual({ status: 'working', turnStartedAt: null })
  expect(afterRequest(startSend(300, second), 'not-sent')!.previous).toBeUndefined()
})

test("a host's list ends or holds each thread's pending send, and changes nothing it does not touch", () => {
  const held = startSend(100)
  const ended = startSend(100)
  const pending = { a: held, b: ended }
  const next = afterReports(pending, [{ id: 'a', ...idle }, { id: 'b', ...running }, { id: 'c', ...idle }])
  expect(next.a).toMatchObject({ token: held.token, heard: true })
  expect(next.b).toBeUndefined()
  expect(afterReports(pending, [{ id: 'c', ...idle }])).toBe(pending)
})
