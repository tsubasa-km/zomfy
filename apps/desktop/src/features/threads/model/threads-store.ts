// Thread records, keyed by thread, as their hosts report them (plan step L17, Branch by Abstraction
// step 3; decision docs/decisions/refactor-client-state.md). Beside each record: a send this window has
// pending (lib/pending-send) and the window's unconfirmed changes (lib/thread-overlay, decision D1).
// Transcripts are not here: they live in transcript-store.ts.
//
// Not wired yet: until step L18 switches the threads API over, records still live in session-store.
// The rules here are session-store's, so the switch changes no behaviour:
// - a host's list replaces that host's records (titles shown in the window's language), keeps other
//   hosts', clears the overlays of the threads it reports and settles their pending sends;
// - threads restored from the last session's snapshot are taken over by their host's first list, which
//   says which ones it took over (they changed while the window was closed, so nothing reacts to them);
// - records stay sorted by creation time.
// Nothing runs at import: restoring from the snapshot is a call (restoreThreads), made by L18's wiring.

import type { SessionInfo } from '@zomfy/protocol'
import { createExternalStore } from '@/stores/external-store'
import { hostSnapshot, saveSessionsSnapshot, sessionsSnapshot } from '@/lib/host-snapshots'
import { afterReports, afterSettled, shownTurn, startAsk, startResume, startSend, type PendingSend } from '@/lib/pending-send'
import { afterReported, type ThreadOverlay } from '@/lib/thread-overlay'
import { shownTitle } from '@/lib/thread-title'
import type { HostId } from '@/features/projects'
import type { ThreadRecord } from './types'

export interface ThreadsState {
  /** Every thread this window knows, oldest first. */
  records: ThreadRecord[]
  /** Sends (and resumes, and asks) this window has pending, by thread. */
  pendingSends: Readonly<Record<string, PendingSend>>
  /** The window's unconfirmed changes, by thread. */
  overlays: Readonly<Record<string, ThreadOverlay>>
}

const store = createExternalStore<ThreadsState>({ records: [], pendingSends: {}, overlays: {} })

/** Threads shown from the last session's snapshot until their host lists them again. */
const restored = new Set<string>()

const byCreation = (a: ThreadRecord, b: ThreadRecord) => a.createdAt - b.createdAt

function recordOf(hostId: HostId, info: SessionInfo & { workspaceId: string }): ThreadRecord {
  return { ...info, title: shownTitle(info.title), hostId, workspaceId: info.workspaceId }
}

export function getThreadsState(): ThreadsState {
  return store.get()
}

export function subscribeThreadRecords(listener: () => void): () => void {
  return store.subscribe(listener)
}

/** Subscribes to a value derived from the threads' state (by Object.is, or `equal`). */
export function useThreadsState<T>(select: (state: ThreadsState) => T, equal?: (a: T, b: T) => boolean): T {
  return store.use(select, equal)
}

/**
 * The threads each host had when the window last closed, so the first frame already shows them; a host
 * is restored only when its own snapshot is there too. Connecting replaces them with what the host says.
 */
export function restoreThreads(hostIds: HostId[]): void {
  const records: ThreadRecord[] = []
  const seen = new Set<HostId>()
  for (const id of hostIds) {
    if (seen.has(id) || !hostSnapshot(id)) continue
    seen.add(id)
    for (const info of sessionsSnapshot(id)) {
      if (info.workspaceId === null) continue
      restored.add(info.id)
      records.push(recordOf(id, { ...info, workspaceId: info.workspaceId }))
    }
  }
  store.update((state) => ({ ...state, records: [...state.records, ...records].sort(byCreation) }))
}

/**
 * Applies one host's list. Returns the threads it took over from the last session's snapshot: they
 * changed while the window was closed, not just now, so nothing reacts to them (app/thread-reactions).
 */
export function applyThreadList(hostId: HostId, list: SessionInfo[]): ReadonlySet<string> {
  saveSessionsSnapshot(hostId, list)
  const state = store.get()
  const takenOver = new Set(state.records.filter((r) => r.hostId === hostId && restored.has(r.id)).map((r) => r.id))
  for (const id of takenOver) restored.delete(id)
  const listed = list.filter((info): info is SessionInfo & { workspaceId: string } => info.workspaceId !== null)
  const records = [...state.records.filter((r) => r.hostId !== hostId), ...listed.map((info) => recordOf(hostId, info))].sort(byCreation)
  // A prompt this window sent is working before the host says so (lib/pending-send).
  const pendingSends = afterReports(state.pendingSends, listed)
  const overlays = afterReported(state.overlays, list)
  store.set({ records, pendingSends, overlays })
  return takenOver
}

/** A thread this window just started (or forked, or resumed): it joins the list, in place of any with its id. */
export function addThread(record: ThreadRecord): void {
  store.update((state) => ({
    ...state,
    records: [...state.records.filter((r) => r.id !== record.id), { ...record, title: shownTitle(record.title) }]
  }))
}

/** Drops threads from the list (their pending sends and overlays stay until their host reports them, as in session-store). */
export function removeThreads(ids: ReadonlySet<string>): void {
  if (ids.size === 0) return
  store.update((state) => ({ ...state, records: state.records.filter((r) => !ids.has(r.id)) }))
}

function setPendingSend(id: string, pending: PendingSend | undefined): void {
  store.update((state) => {
    const { [id]: _, ...rest } = state.pendingSends
    return { ...state, pendingSends: pending ? { ...rest, [id]: pending } : rest }
  })
}

/** The window sent a prompt, or asked to resume a turn: the thread reads as working until the host reports it. */
export function beginSend(id: string, kind: 'send' | 'resume' = 'send'): symbol {
  const pending = (kind === 'send' ? startSend : startResume)(Date.now(), store.get().pendingSends[id])
  setPendingSend(id, pending)
  return pending.token
}

/** The request settled (lib/pending-send afterRequest); what the host reported meanwhile may take effect. */
export function endSend(id: string, token: symbol, outcome: 'not-sent' | 'replied' | 'failed'): void {
  const pending = store.get().pendingSends[id]
  const next = afterSettled(pending, token, outcome)
  if (next !== pending) setPendingSend(id, next)
}

/** The host asked for an approval: the thread reads as needing you until the host reports again. */
export function beginAsk(id: string): void {
  const { records, pendingSends } = store.get()
  const record = records.find((r) => r.id === id)
  if (record) setPendingSend(id, startAsk(shownTurn(record, pendingSends[id]).turnStartedAt, pendingSends[id]))
}

/** The window changed a thread before its host confirmed it: shown over its record until the host reports it again. */
export function overlayThread(id: string, change: ThreadOverlay): void {
  store.update((state) => ({ ...state, overlays: { ...state.overlays, [id]: { ...state.overlays[id], ...change } } }))
}
