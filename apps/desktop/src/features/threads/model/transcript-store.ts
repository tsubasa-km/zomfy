// Transcripts, keyed by thread id (plan step L17, Branch by Abstraction step 3; decision
// docs/decisions/refactor-client-state.md). A streamed chunk changes one thread's entry and nothing
// else, so readers of other threads, and of the thread list, are not touched by it.
//
// Not wired yet: until step L18 switches the threads API over, transcripts still live in
// session-store. The rules here are session-store's, so the switch changes no behaviour:
// - a thread has an entry only once it is known (added); changes to an unknown thread are ignored;
// - marking a transcript loaded (a replay starts) keeps only the approvals still waiting.

import { createExternalStore } from '@/stores/external-store'
import type { ThreadItem } from './types'

export interface Transcript {
  items: ThreadItem[]
  /** Whether this window has the transcript (created here, or replayed with session/load). */
  loaded: boolean
}

const store = createExternalStore<Record<string, Transcript>>({})

const NO_ITEMS: ThreadItem[] = []

export function getTranscriptEntry(id: string): Transcript | undefined {
  return store.get()[id]
}

export function getTranscriptItems(id: string): ThreadItem[] {
  return store.get()[id]?.items ?? NO_ITEMS
}

export function subscribeTranscripts(listener: () => void): () => void {
  return store.subscribe(listener)
}

/** Subscribes to a value derived from one thread's transcript (by Object.is, or `equal`). */
export function useTranscriptSelection<T>(id: string, select: (items: ThreadItem[]) => T, equal?: (a: T, b: T) => boolean): T {
  return store.use((all) => select(all[id]?.items ?? NO_ITEMS), equal)
}

export function useTranscriptLoadedFlag(id: string): boolean {
  return store.use((all) => all[id]?.loaded ?? false)
}

/** A thread becomes known: it starts with an empty transcript, or keeps the one it has. */
export function addTranscript(id: string, loaded: boolean): void {
  if (store.get()[id]) return
  store.update((all) => ({ ...all, [id]: { items: [], loaded } }))
}

/** Changes one thread's transcript; an unknown thread is left alone. */
export function updateTranscriptItems(id: string, change: (items: ThreadItem[]) => ThreadItem[]): void {
  const current = store.get()[id]
  if (!current) return
  const items = change(current.items)
  if (items === current.items) return
  store.update((all) => ({ ...all, [id]: { ...current, items } }))
}

/**
 * A replay rebuilds the transcript, in one write: `rebuild` gets what survives it (an approval asked
 * before it, a workflow's or an automation's turn) and returns the whole transcript, now loaded.
 */
export function loadTranscriptItems(id: string, rebuild: (kept: ThreadItem[]) => ThreadItem[]): void {
  const current = store.get()[id]
  if (!current) return
  const items = rebuild(current.items.filter((i) => i.kind === 'permission' && i.chosen === null))
  store.update((all) => ({ ...all, [id]: { loaded: true, items } }))
}

/** Threads that are gone take their transcripts with them. */
export function removeTranscripts(ids: Iterable<string>): void {
  const gone = [...ids].filter((id) => store.get()[id])
  if (gone.length === 0) return
  store.update((all) => {
    const next = { ...all }
    for (const id of gone) delete next[id]
    return next
  })
}

/** Runs `apply` now; readers hear of the transcripts it changed once, a frame later (streamed chunks). */
export function batchTranscriptsUntilFrame(apply: () => void): void {
  store.batchUntilFrame(apply)
}
