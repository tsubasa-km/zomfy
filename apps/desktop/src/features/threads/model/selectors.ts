// The threads feature's read API (plan step L4, Branch by Abstraction step 1). Thread records and their
// transcripts still live in session-store; every reader goes through these functions, so step L18 can
// move the state into the feature's own stores without touching the readers again.
// A selector module only reads (rule R8): no writer of session-store is imported here.
// A thread's shown status is computed here: its record holds what the host reported, and a send this
// window has pending shows it working (lib/pending-send).

import { useRef } from 'react'
import { getState, subscribeStore, useStore, type Session, type StoreState } from '@/session-store'
import { withPendingSend, type PendingSend } from '@/lib/pending-send'
import { withOverlay, type ThreadOverlay } from '@/lib/thread-overlay'
import { keepIfEqual } from '@/stores/external-store'
import type { ThreadItem } from './types'

// Shown threads are cached so that a reader gets the same objects while nothing they come from changed.
// The window's unconfirmed changes (lib/thread-overlay) show over the record too.
const shownThread = new WeakMap<Session, { pending?: PendingSend; overlay?: ThreadOverlay; thread: Session }>()
let shownList: { sessions: Session[]; pendingSends: StoreState['pendingSends']; overlays: StoreState['overlays']; threads: Session[] } | null = null

function shown(s: Session, pending: PendingSend | undefined, overlay: ThreadOverlay | undefined): Session {
  if (!pending && !overlay) return s
  const hit = shownThread.get(s)
  if (hit && hit.pending === pending && hit.overlay === overlay) return hit.thread
  const thread = withOverlay(withPendingSend(s, pending), overlay)
  shownThread.set(s, { pending, overlay, thread })
  return thread
}

function threadsOf(state: StoreState): Session[] {
  const { sessions, pendingSends, overlays } = state
  if (shownList?.sessions === sessions && shownList.pendingSends === pendingSends && shownList.overlays === overlays) return shownList.threads
  const plain = Object.keys(pendingSends).length === 0 && Object.keys(overlays).length === 0
  const threads = plain ? sessions : sessions.map((s) => shown(s, pendingSends[s.id], overlays[s.id]))
  shownList = { sessions, pendingSends, overlays, threads }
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
 * Subscribes to a value derived from the threads. `select` must return the same value (by `Object.is`)
 * while nothing it reads changed, or `equal` must say so: to pick a filtered list, pass `shallowEqual`
 * (stores/external-store) and the component re-renders only when the list's members change.
 * `select` may read transcripts through getTranscript (the inbox and the helper-approval check do), so
 * when transcripts get their own store (L18) this and useThreadsWith subscribe to it too.
 */
export function useThreads<T>(select: (threads: Session[]) => T, equal?: (a: T, b: T) => boolean): T {
  const last = useRef<{ value: T } | null>(null)
  return useStore((s) => keepIfEqual(last, select(threadsOf(s)), equal))
}

/**
 * Subscribes to a value derived from the threads together with the rest of session-store (hosts,
 * unread marks, the floating workspace). Readers that need both use this instead of reading
 * `s.sessions`, so that when the threads move to their own store (L18) only this function changes, to
 * subscribe to both. Same rule as `useThreads`, including the optional `equal`.
 */
export function useThreadsWith<T>(select: (threads: Session[], state: StoreState) => T, equal?: (a: T, b: T) => boolean): T {
  const last = useRef<{ value: T } | null>(null)
  return useStore((s) => keepIfEqual(last, select(threadsOf(s), s), equal))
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
