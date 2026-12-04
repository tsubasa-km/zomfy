// The threads feature's read API (plan step L4, Branch by Abstraction step 1). Thread records and their
// transcripts still live in session-store; every reader goes through these functions, so step L18 can
// move the state into the feature's own stores without touching the readers again.
// A selector module only reads (rule R8): no writer of session-store is imported here.
// A thread's shown status is computed here (lib/shown-thread): its record holds what the host reported;
// an unanswered approval shows it needing you, and a send this window has pending shows it working.

import { getState, subscribeStore, useStore, type Session, type StoreState } from '@/session-store'
import type { PendingSend } from '@/lib/pending-send'
import { hasOpenApproval, shownThread } from '@/lib/shown-thread'
import type { ThreadItem } from './types'

// Shown threads are cached so that a reader gets the same objects while nothing they come from changed.
const shownCache = new WeakMap<Session, { pending: PendingSend | undefined; thread: Session }>()
let shownList: { sessions: Session[]; pendingSends: StoreState['pendingSends']; threads: Session[] } | null = null

function shown(s: Session, pending: PendingSend | undefined): Session {
  if (!pending && !hasOpenApproval(s.items)) return s
  const hit = shownCache.get(s)
  if (hit && hit.pending === pending) return hit.thread
  const thread = shownThread(s, pending)
  shownCache.set(s, { pending, thread })
  return thread
}

function threadsOf(state: StoreState): Session[] {
  if (shownList?.sessions === state.sessions && shownList.pendingSends === state.pendingSends) return shownList.threads
  const { sessions, pendingSends } = state
  const threads = sessions.map((s) => shown(s, pendingSends[s.id]))
  shownList = { sessions, pendingSends, threads }
  return threads
}

/** Every thread this window knows, oldest first. */
export function getThreads(): Session[] {
  return threadsOf(getState())
}

export function getThread(id: string): Session | undefined {
  return getThreads().find((s) => s.id === id)
}

/**
 * Subscribes to a value derived from the threads. As with `useStore`, `select` must return the same
 * value (by `Object.is`) while nothing it reads changed: pick existing objects, don't build new ones.
 * `select` may read transcripts through getTranscript (the inbox and the helper-approval check do), so
 * when transcripts get their own store (L18) this and useThreadsWith subscribe to it too.
 */
export function useThreads<T>(select: (threads: Session[]) => T): T {
  return useStore((s) => select(threadsOf(s)))
}

/**
 * Subscribes to a value derived from the threads together with the rest of session-store (hosts,
 * unread marks, the floating workspace). Readers that need both use this instead of reading
 * `s.sessions`, so that when the threads move to their own store (L18) only this function changes, to
 * subscribe to both. Same rule as `useThreads`: return a value that stays `Object.is`-equal.
 */
export function useThreadsWith<T>(select: (threads: Session[], state: StoreState) => T): T {
  return useStore((s) => select(threadsOf(s), s))
}

export function useThread(id: string): Session | undefined {
  return useStore((s) => threadsOf(s).find((x) => x.id === id))
}

const NO_ITEMS: ThreadItem[] = []

/** The transcript this window has for a thread; empty while it is not loaded. */
export function getTranscript(id: string): ThreadItem[] {
  return getThread(id)?.items ?? NO_ITEMS
}

export function useTranscript(id: string): ThreadItem[] {
  return useStore((s) => s.sessions.find((x) => x.id === id)?.items ?? NO_ITEMS)
}

/**
 * Subscribes to a value derived from one thread's transcript, re-rendering only when that value
 * changes (by `Object.is`), not with every streamed chunk.
 */
export function useTranscriptWith<T>(id: string, select: (items: ThreadItem[]) => T): T {
  return useStore((s) => select(s.sessions.find((x) => x.id === id)?.items ?? NO_ITEMS))
}

export function useTranscriptLoaded(id: string): boolean {
  return useStore((s) => s.sessions.find((x) => x.id === id)?.loaded ?? false)
}

/** Whether this window has a thread's transcript (created here, or replayed). */
export function isTranscriptLoaded(id: string): boolean {
  return getThread(id)?.loaded ?? false
}

/** Called after any change to the threads (and, until L18, to anything else in session-store). */
export function subscribeThreads(listener: () => void): () => void {
  return subscribeStore(listener)
}
