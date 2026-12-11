#!/usr/bin/env bun
// Measures, without a browser, what a long thread costs on its way to the screen: the daemon's replay
// (read and parse the transcript file, compact it, serialize the session/load reply), the window's
// share (parse the reply, write every update into the transcript store, group the rows).
//
//   bun scripts/bench/long-thread.ts [turns...]     default: 60 1000
//
// The transcript is the one scripts/seed-long-thread.ts writes (docs/specs/light-long-threads.md).

import '../../tests/baseline/browser-globals'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type * as acp from '@agentclientprotocol/sdk'
import { longThreadUpdates } from '../seed-long-thread'
import { compactTranscript } from '../../../../packages/daemon/src/transcript-compaction'

const threads = await import('../../src/features/threads')
const { addThread, getTranscript } = threads
const { buildTranscript } = await import('../../src/components/native-chat/native-chat-transcript-model')

function time<T>(run: () => T): [T, number] {
  const start = performance.now()
  const out = run()
  return [out, performance.now() - start]
}

const turnsList = process.argv.slice(2).map(Number).filter(Boolean)
const dir = mkdtempSync(join(tmpdir(), 'zomfy-long-bench-'))
for (const turns of turnsList.length ? turnsList : [60, 1000]) {
  const id = `bench-${turns}`
  const file = join(dir, `${id}.jsonl`)
  writeFileSync(file, longThreadUpdates(id, turns).map((u) => JSON.stringify(u)).join('\n') + '\n')
  // Daemon: readTranscript, compactTranscript, the reply as it goes over the socket.
  const [updates, parse] = time(() => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as acp.SessionUpdate))
  const [compacted, compact] = time(() => compactTranscript(updates))
  const [wire, serialize] = time(() => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { _meta: { updates: compacted } } }))
  // Window: parse the reply, apply it as session/replayed does, group the rows.
  const [reply, receive] = time(() => JSON.parse(wire) as { result: { _meta: { updates: acp.SessionUpdate[] } } })
  addThread({ id, hostId: 'local', workspaceId: 'w', title: id, cwd: '/repo', createdAt: 0, status: 'idle', turnStartedAt: null } as never, false)
  // As app/thread-events applies session/replayed: one write (applyReplayedTranscript) where it exists.
  const notifications = reply.result._meta.updates.map((update) => ({ sessionId: id, update }))
  const [, apply] = time(() => threads.applyReplayedTranscript(id, notifications))
  const items = getTranscript(id)
  const [model, group] = time(() => buildTranscript(items, false, '/repo'))
  const heap = process.memoryUsage().heapUsed
  // What a loaded transcript keeps in the window's memory: the heap before and after one more load,
  // into a fresh thread, with nothing but the store holding on to it.
  const kept = `${id}-kept`
  addThread({ id: kept, hostId: 'local', workspaceId: 'w', title: kept, cwd: '/repo', createdAt: 0, status: 'idle', turnStartedAt: null } as never, false)
  Bun.gc(true)
  const before = process.memoryUsage().heapUsed
  ;(() => {
    const parsed = JSON.parse(wire) as { result: { _meta: { updates: acp.SessionUpdate[] } } }
    threads.applyReplayedTranscript(kept, parsed.result._meta.updates.map((update) => ({ sessionId: kept, update })))
  })()
  Bun.gc(true)
  const transcriptMB = +((process.memoryUsage().heapUsed - before) / 1e6).toFixed(1)
  threads.removeThreads(new Set([id, kept]))
  console.log(
    JSON.stringify({
      turns,
      fileBytes: statSync(file).size,
      updates: updates.length,
      compacted: compacted.length,
      wireBytes: wire.length,
      items: items.length,
      rows: model.rows.length,
      ms: { daemonParse: +parse.toFixed(1), compact: +compact.toFixed(1), serialize: +serialize.toFixed(1), windowParse: +receive.toFixed(1), storeApply: +apply.toFixed(1), group: +group.toFixed(1) },
      heapMB: +(heap / 1e6).toFixed(1),
      transcriptMB
    })
  )
}
rmSync(dir, { recursive: true, force: true })
