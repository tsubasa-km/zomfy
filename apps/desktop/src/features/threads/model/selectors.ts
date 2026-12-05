// The threads feature's read API. Thread records live in threads-store.ts and transcripts in
// transcript-store.ts (plan step L18, Branch by Abstraction step 4); readers go through these functions
// only. A selector module only reads (rule R8): no writer of a store is imported here.
// A thread's shown status is computed here: its record holds what the host reported, a send this window
// has pending shows it working (lib/pending-send), and the window's unconfirmed changes show over it
// (lib/thread-overlay).

import { useRef, useSyncExternalStore } from 'react'
import { allWorkspaces, getState, subscribeStore, useStore, type StoreState } from '@/session-store'
import type { ProjectRef } from '@/features/projects'
import { withPendingSend, type PendingSend } from '@/lib/pending-send'
import { withOverlay, type ThreadOverlay } from '@/lib/thread-overlay'
import { keepIfEqual, shallowEqual } from '@/stores/external-store'
import { getThreadsState, subscribeThreadRecords, type ThreadsState } from './threads-store'
import { getTranscriptEntry, getTranscriptItems, subscribeTranscripts, useTranscriptLoadedFlag, useTranscriptSelection } from './transcript-store'
import type { ThreadItem, ThreadRecord } from './types'
import { projectOfThreadIn } from './thread-project'
import { isThreadInFolder } from './thread-place'
import { chatFolderBelow } from '@/lib/link-targets'

// Shown threads are cached so that a reader gets the same objects while nothing they come from changed.
const shownThread = new WeakMap<ThreadRecord, { pending?: PendingSend; overlay?: ThreadOverlay; thread: ThreadRecord }>()
let shownList: { state: ThreadsState; threads: ThreadRecord[] } | null = null

function shown(record: ThreadRecord, pending: PendingSend | undefined, overlay: ThreadOverlay | undefined): ThreadRecord {
  if (!pending && !overlay) return record
  const hit = shownThread.get(record)
  if (hit && hit.pending === pending && hit.overlay === overlay) return hit.thread
  const thread = withOverlay(withPendingSend(record, pending), overlay)
  shownThread.set(record, { pending, overlay, thread })
  return thread
}

function threadsOf(state: ThreadsState): ThreadRecord[] {
  if (shownList?.state === state) return shownList.threads
  const { records, pendingSends, overlays } = state
  const plain = Object.keys(pendingSends).length === 0 && Object.keys(overlays).length === 0
  const threads = plain ? records : records.map((r) => shown(r, pendingSends[r.id], overlays[r.id]))
  shownList = { state, threads }
  return threads
}

type Subscribe = (listener: () => void) => () => void

function subscribeAll(...subscribes: Subscribe[]): Subscribe {
  return (listener) => {
    const stops = subscribes.map((subscribe) => subscribe(listener))
    return () => {
      for (const stop of stops) stop()
    }
  }
}

// Selectors over the threads may read transcripts (the inbox, the helper-approval check), so they follow both.
const subscribeThreadsAndTranscripts = subscribeAll(subscribeThreadRecords, subscribeTranscripts)
const subscribeThreadsAndSessionStore = subscribeAll(subscribeThreadRecords, subscribeTranscripts, subscribeStore)

/** Every thread this window knows, oldest first. */
export function getThreads(): ThreadRecord[] {
  return threadsOf(getThreadsState())
}

/**
 * The project `thread` belongs to, as a ProjectRef (its host project on its host); null for No project.
 * The only way to a thread's project: never work it out from its folder (rule TP2).
 */
export function projectOfThread(thread: ThreadRecord): ProjectRef | null {
  return projectOfThreadIn(thread, allWorkspaces())
}

/** The threads that run in folder `folderId`, oldest first. */
export function threadsInFolder(folderId: string): ThreadRecord[] {
  return getThreads().filter((thread) => isThreadInFolder(thread, folderId))
}

/** Subscribes to the threads in folder `folderId`; a new list only when one of them changed. */
export function useThreadsInFolder(folderId: string): ThreadRecord[] {
  return useThreads((threads) => threads.filter((thread) => isThreadInFolder(thread, folderId)), shallowEqual)
}

/**
 * Where the thread runs below its folder's root, `/` between parts; null at the root itself
 * (docs/specs/import-keeps-its-folder.md).
 */
export function useThreadFolderBelow(thread: ThreadRecord): string | null {
  return useStore((s) => chatFolderBelow(thread.cwd, allWorkspaces(s).find((w) => w.id === thread.workspaceId)?.path))
}

export function getThread(id: string): ThreadRecord | undefined {
  return getThreads().find((s) => s.id === id)
}

/**
 * Subscribes to a value derived from the threads. `select` must return the same value (by `Object.is`)
 * while nothing it reads changed, or `equal` must say so: to pick a filtered list, pass `shallowEqual`
 * (stores/external-store) and the component re-renders only when the list's members change.
 * `select` may read transcripts through getTranscript.
 */
export function useThreads<T>(select: (threads: ThreadRecord[]) => T, equal?: (a: T, b: T) => boolean): T {
  const last = useRef<{ value: T } | null>(null)
  return useSyncExternalStore(subscribeThreadsAndTranscripts, () => keepIfEqual(last, select(getThreads()), equal))
}

/**
 * Subscribes to a value derived from the threads together with the rest of session-store (hosts,
 * unread marks, the floating workspace). Same rule as `useThreads`, including the optional `equal`.
 */
export function useThreadsWith<T>(select: (threads: ThreadRecord[], state: StoreState) => T, equal?: (a: T, b: T) => boolean): T {
  const last = useRef<{ value: T } | null>(null)
  return useSyncExternalStore(subscribeThreadsAndSessionStore, () => keepIfEqual(last, select(getThreads(), getState()), equal))
}

export function useThread(id: string): ThreadRecord | undefined {
  return useSyncExternalStore(subscribeThreadRecords, () => getThread(id))
}

/** The transcript this window has for a thread; empty while it is not loaded. */
export function getTranscript(id: string): ThreadItem[] {
  return getTranscriptItems(id)
}

export function useTranscript(id: string): ThreadItem[] {
  return useTranscriptSelection(id, (items) => items)
}

/**
 * Subscribes to a value derived from one thread's transcript, re-rendering only when that value
 * changes (by `Object.is`), not with every streamed chunk.
 */
export function useTranscriptWith<T>(id: string, select: (items: ThreadItem[]) => T): T {
  return useTranscriptSelection(id, select)
}

export function useTranscriptLoaded(id: string): boolean {
  return useTranscriptLoadedFlag(id)
}

/** Whether this window has a thread's transcript (created here, or replayed). */
export function isTranscriptLoaded(id: string): boolean {
  return getTranscriptEntry(id)?.loaded ?? false
}

/** Called after any change to the threads or their transcripts. */
export function subscribeThreads(listener: () => void): () => void {
  return subscribeThreadsAndTranscripts(listener)
}
