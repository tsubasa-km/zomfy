import { expect, test } from 'bun:test'
import { afterReported, withOverlay } from '../src/lib/thread-overlay.ts'
import type { ThreadRecord } from '../src/features/threads/model/types.ts'

const record = { id: 'chat', title: 'Old name', archived: false } as ThreadRecord

test("the window's unconfirmed changes show over the host's record", () => {
  expect(withOverlay(record, { title: 'New name' })).toMatchObject({ id: 'chat', title: 'New name', archived: false })
  expect(withOverlay(record, undefined)).toBe(record)
})

test("a host's report of a thread drops its overlay and leaves the others", () => {
  const overlays = { chat: { title: 'New name' }, other: { archived: true } }
  expect(afterReported(overlays, [{ id: 'chat' }])).toEqual({ other: { archived: true } })
  expect(afterReported(overlays, [{ id: 'third' }])).toBe(overlays)
})
