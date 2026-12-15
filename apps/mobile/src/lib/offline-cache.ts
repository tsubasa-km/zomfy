// Offline reading (docs/specs/mobile/app.md, "Offline"; docs/specs/mobile/catch-up-2026-12.md,
// change 13): each host's lists (projects, folders, chats, the Inbox) as last seen, and the last
// transcript of the chats opened most recently, kept in files so the phone shows them after a cold
// start with no host reachable. What is shown from here is replaced by the host's own once it
// answers. No React Native imports, so it is tested with bun; the files are behind CacheStorage.

import type { HarnessState, SessionInfo, TodoItem } from '@zomfy/protocol'
import type { Timers } from './routes'
import type { TranscriptItem } from './transcript'

/** Named text files: a folder on the phone, localStorage in the web build. */
export interface CacheStorage {
  read(name: string): Promise<string | null>
  write(name: string, text: string): Promise<void>
  remove(name: string): Promise<void>
}

export interface HostSnapshot {
  harness: HarnessState | null
  sessions: SessionInfo[]
  todos: TodoItem[] | null
  savedAt: number
}

/** How many chats keep their last transcript. */
export const RECENT_TRANSCRIPTS = 10
/** The newest items of a transcript that are kept, and how much of one tool call's output. */
export const MAX_ITEMS = 300
export const MAX_OUTPUT = 4000
/** Saves wait this long after the last change, so a busy chat is not written on every update. */
export const SAVE_DELAY_MS = 3000

const HOSTS_FILE = 'hosts.json'
const INDEX_FILE = 'transcripts.json'

type IndexEntry = { hostId: string; sessionId: string; at: number }

export const transcriptFile = (hostId: string, sessionId: string): string => `chat-${`${hostId}_${sessionId}`.replace(/[^\w-]/g, '_')}.json`

/** The newest items, each tool call's output cut short: enough to read what happened. */
export function trimTranscript(items: readonly TranscriptItem[]): TranscriptItem[] {
  return items.slice(-MAX_ITEMS).map((item) => (item.kind === 'tool' && item.output.length > MAX_OUTPUT ? { ...item, output: `${item.output.slice(0, MAX_OUTPUT)}…` } : item))
}

/** The index with this chat moved to the front, and the entries that fall off its end. */
export function touchIndex(index: readonly IndexEntry[], hostId: string, sessionId: string, at: number): { index: IndexEntry[]; dropped: IndexEntry[] } {
  const rest = index.filter((e) => e.hostId !== hostId || e.sessionId !== sessionId)
  const next = [{ hostId, sessionId, at }, ...rest]
  return { index: next.slice(0, RECENT_TRANSCRIPTS), dropped: next.slice(RECENT_TRANSCRIPTS) }
}

function parse<T>(text: string | null, valid: (value: unknown) => boolean, fallback: T): T {
  if (!text) return fallback
  try {
    const value: unknown = JSON.parse(text)
    return valid(value) ? (value as T) : fallback
  } catch {
    return fallback
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export class OfflineCache {
  private hosts: Record<string, HostSnapshot> = {}
  private index: IndexEntry[] = []
  private readonly pending = new Map<string, unknown>()

  constructor(
    private readonly storage: CacheStorage,
    private readonly timers: Timers
  ) {}

  private now(): number {
    return this.timers.now()
  }

  async load(): Promise<void> {
    this.hosts = parse(await this.storage.read(HOSTS_FILE).catch(() => null), isObject, {})
    this.index = parse(await this.storage.read(INDEX_FILE).catch(() => null), Array.isArray, [])
  }

  /** A host's lists as last seen; null when none were kept. */
  host(hostId: string): HostSnapshot | null {
    const snapshot = this.hosts[hostId]
    return snapshot && Array.isArray(snapshot.sessions) ? snapshot : null
  }

  /** Keeps a host's lists, written a moment after the last change. */
  saveHost(hostId: string, lists: Omit<HostSnapshot, 'savedAt'>): void {
    this.hosts = { ...this.hosts, [hostId]: { ...lists, savedAt: this.now() } }
    this.later(HOSTS_FILE, () => this.storage.write(HOSTS_FILE, JSON.stringify(this.hosts)))
  }

  /** A chat's transcript as last seen; null when it is not among the recent ones. */
  async transcript(hostId: string, sessionId: string): Promise<TranscriptItem[] | null> {
    if (!this.index.some((e) => e.hostId === hostId && e.sessionId === sessionId)) return null
    return parse<TranscriptItem[] | null>(await this.storage.read(transcriptFile(hostId, sessionId)).catch(() => null), Array.isArray, null)
  }

  /** Keeps a chat's transcript among the recent ones (trimmed), written a moment after the last change. */
  saveTranscript(hostId: string, sessionId: string, items: readonly TranscriptItem[]): void {
    const { index, dropped } = touchIndex(this.index, hostId, sessionId, this.now())
    this.index = index
    const file = transcriptFile(hostId, sessionId)
    const kept = trimTranscript(items)
    this.later(file, async () => {
      await this.storage.write(file, JSON.stringify(kept))
      await this.storage.write(INDEX_FILE, JSON.stringify(this.index))
      for (const old of dropped) await this.storage.remove(transcriptFile(old.hostId, old.sessionId)).catch(() => undefined)
    })
  }

  /** Forgets a host that was unpaired: its lists and its chats' transcripts. */
  async dropHost(hostId: string): Promise<void> {
    const { [hostId]: _dropped, ...rest } = this.hosts
    this.hosts = rest
    const gone = this.index.filter((e) => e.hostId === hostId)
    this.index = this.index.filter((e) => e.hostId !== hostId)
    await this.storage.write(HOSTS_FILE, JSON.stringify(this.hosts)).catch(() => undefined)
    await this.storage.write(INDEX_FILE, JSON.stringify(this.index)).catch(() => undefined)
    for (const e of gone) await this.storage.remove(transcriptFile(e.hostId, e.sessionId)).catch(() => undefined)
  }

  private later(key: string, write: () => Promise<void>): void {
    const timer = this.pending.get(key)
    if (timer !== undefined) this.timers.clearTimeout(timer)
    this.pending.set(
      key,
      this.timers.setTimeout(() => {
        this.pending.delete(key)
        void write().catch(() => undefined)
      }, SAVE_DELAY_MS)
    )
  }
}
