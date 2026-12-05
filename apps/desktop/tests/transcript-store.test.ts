import { describe, expect, test } from 'bun:test'
import type { ThreadItem } from '../src/features/threads/model/types.ts'
import {
  addTranscript,
  getTranscriptEntry,
  loadTranscriptItems,
  removeTranscripts,
  subscribeTranscripts,
  getTranscriptItems,
  updateTranscriptItems
} from '../src/features/threads/model/transcript-store.ts'

// Transcripts keyed by thread: a chunk for one thread leaves every other thread's entry as it was.

const agent = (text: string): ThreadItem => ({ kind: 'agent', text })
const ask = (requestId: string, chosen: string | null): ThreadItem => ({ kind: 'permission', requestId, title: 'Edit', options: [], chosen })

describe('transcript store', () => {
  test('a thread starts empty once added, and keeps what it has when added again', () => {
    addTranscript('t1', false)
    expect(getTranscriptEntry('t1')).toEqual({ items: [], loaded: false })
    updateTranscriptItems('t1', (items) => [...items, agent('hi')])
    addTranscript('t1', true)
    expect(getTranscriptEntry('t1')).toEqual({ items: [agent('hi')], loaded: false })
  })

  test('a change to one thread leaves the others as they were', () => {
    addTranscript('a', true)
    addTranscript('b', true)
    updateTranscriptItems('b', () => [agent('b says')])
    const b = getTranscriptEntry('b')
    updateTranscriptItems('a', (items) => [...items, agent('chunk')])
    expect(getTranscriptItems('a')).toEqual([agent('chunk')])
    expect(getTranscriptEntry('b')).toBe(b!)
  })

  test('changes to a thread it does not know are ignored, as session-store does', () => {
    updateTranscriptItems('unknown', () => [agent('lost')])
    expect(getTranscriptEntry('unknown')).toBeUndefined()
    expect(getTranscriptItems('unknown')).toEqual([])
  })

  test('a change that returns the same items notifies nobody', () => {
    addTranscript('same', true)
    let calls = 0
    const stop = subscribeTranscripts(() => calls++)
    updateTranscriptItems('same', (items) => items)
    updateTranscriptItems('same', (items) => [...items, agent('x')])
    stop()
    expect(calls).toBe(1)
  })

  test('loading a transcript keeps only the approvals still waiting, and writes it once', () => {
    addTranscript('r', false)
    updateTranscriptItems('r', () => [agent('old'), ask('answered', 'allow'), ask('waiting', null)])
    let kept: ThreadItem[] = []
    let calls = 0
    const stop = subscribeTranscripts(() => calls++)
    loadTranscriptItems('r', (items) => {
      kept = items
      return [agent('replayed'), ...items]
    })
    stop()
    expect(kept).toEqual([ask('waiting', null)])
    expect(getTranscriptEntry('r')).toEqual({ loaded: true, items: [agent('replayed'), ask('waiting', null)] })
    expect(calls).toBe(1)
  })

  test('removed threads take their transcripts with them', () => {
    addTranscript('gone', true)
    addTranscript('stays', true)
    removeTranscripts(['gone', 'never-known'])
    expect(getTranscriptEntry('gone')).toBeUndefined()
    expect(getTranscriptEntry('stays')).toBeDefined()
  })
})
