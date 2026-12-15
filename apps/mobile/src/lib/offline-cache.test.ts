import { describe, expect, test } from 'bun:test'
import type { SessionInfo } from '@zomfy/protocol'
import { MAX_ITEMS, MAX_OUTPUT, OfflineCache, RECENT_TRANSCRIPTS, SAVE_DELAY_MS, transcriptFile, trimTranscript, type CacheStorage } from './offline-cache'
import { FakeTimers } from './testing'
import type { TranscriptItem } from './transcript'

class MemoryStorage implements CacheStorage {
  readonly files = new Map<string, string>()
  writes = 0
  read = async (name: string) => this.files.get(name) ?? null
  write = async (name: string, text: string) => {
    this.writes++
    this.files.set(name, text)
  }
  remove = async (name: string) => {
    this.files.delete(name)
  }
}

const chat = (id: string) => ({ id, title: id }) as SessionInfo
const said = (text: string): TranscriptItem[] => [{ kind: 'agent', id: 'a', text }]

describe('offline reading', () => {
  test("a host's lists survive a cold start, written once after a burst of changes", async () => {
    const storage = new MemoryStorage()
    const timers = new FakeTimers()
    const cache = new OfflineCache(storage, timers)
    await cache.load()
    expect(cache.host('h1')).toBeNull()
    cache.saveHost('h1', { harness: null, sessions: [chat('s1')], todos: null })
    cache.saveHost('h1', { harness: null, sessions: [chat('s1'), chat('s2')], todos: [] })
    expect(storage.writes).toBe(0)
    await timers.advance(SAVE_DELAY_MS)
    expect(storage.writes).toBe(1)

    const after = new OfflineCache(storage, new FakeTimers())
    await after.load()
    expect(after.host('h1')?.sessions.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(after.host('h1')?.todos).toEqual([])
  })

  test('the last transcript of the most recently opened chats only; older ones are removed', async () => {
    const storage = new MemoryStorage()
    const timers = new FakeTimers()
    const cache = new OfflineCache(storage, timers)
    await cache.load()
    for (let i = 0; i <= RECENT_TRANSCRIPTS; i++) {
      cache.saveTranscript('h1', `s${i}`, said(`reply ${i}`))
      await timers.advance(SAVE_DELAY_MS)
    }
    expect(await cache.transcript('h1', 's0')).toBeNull()
    expect(storage.files.has(transcriptFile('h1', 's0'))).toBe(false)
    expect(await cache.transcript('h1', `s${RECENT_TRANSCRIPTS}`)).toEqual(said(`reply ${RECENT_TRANSCRIPTS}`))
    // Opened again, a chat moves to the front.
    cache.saveTranscript('h1', 's1', said('again'))
    await timers.advance(SAVE_DELAY_MS)
    const after = new OfflineCache(storage, new FakeTimers())
    await after.load()
    expect(await after.transcript('h1', 's1')).toEqual(said('again'))
  })

  test('kept transcripts are the newest items, long tool output cut short', () => {
    const many: TranscriptItem[] = Array.from({ length: MAX_ITEMS + 5 }, (_, i) => ({ kind: 'agent', id: `a${i}`, text: `${i}` }))
    expect(trimTranscript(many)[0]).toEqual({ kind: 'agent', id: 'a5', text: '5' })
    const tool: TranscriptItem = { kind: 'tool', id: 't', toolCallId: 't', title: 'Read', toolKind: 'read', status: 'completed', input: {}, output: 'x'.repeat(MAX_OUTPUT + 10) }
    const [cut] = trimTranscript([tool])
    expect(cut?.kind === 'tool' && cut.output.length).toBe(MAX_OUTPUT + 1)
  })

  test('unpairing a host forgets its lists and transcripts; a broken file reads as nothing kept', async () => {
    const storage = new MemoryStorage()
    const timers = new FakeTimers()
    const cache = new OfflineCache(storage, timers)
    await cache.load()
    cache.saveHost('h1', { harness: null, sessions: [chat('s1')], todos: null })
    cache.saveTranscript('h1', 's1', said('hi'))
    await timers.advance(SAVE_DELAY_MS)
    await cache.dropHost('h1')
    expect(cache.host('h1')).toBeNull()
    expect(await cache.transcript('h1', 's1')).toBeNull()
    expect(storage.files.has(transcriptFile('h1', 's1'))).toBe(false)

    storage.files.set('hosts.json', '{not json')
    const broken = new OfflineCache(storage, new FakeTimers())
    await broken.load()
    expect(broken.host('h1')).toBeNull()
  })
})
