// The threads feature's write API (plan step L18): every change to a thread's record or transcript goes
// through here, onto the feature's own stores. A thread's record and its transcript come and go together:
// a thread the window learns of gets an empty transcript (or keeps the one it has), and a thread that
// goes takes its transcript with it, as when both lived in session-store.

import type { SessionInfo } from '@zomfy/protocol'
import type { HostAddress } from '@/daemon/hosts'
import {
  addThread as addRecord,
  applyThreadList as applyRecords,
  beginAsk,
  beginSend,
  endSend,
  getThreadsState,
  overlayThread,
  removeThreads as removeRecords,
  restoreThreads as restoreRecords
} from './threads-store'
import { addTranscript, batchTranscriptsUntilFrame, loadTranscriptItems, removeTranscripts, updateTranscriptItems } from './transcript-store'
import type { ThreadItem, ThreadRecord } from './types'

export { beginAsk, beginSend, endSend, overlayThread }

/** The threads each host had when the window last closed (lib/host-snapshots); their transcripts load later. */
export function restoreThreads(hostIds: HostAddress[]): void {
  const before = new Set(getThreadsState().records.map((r) => r.id))
  restoreRecords(hostIds)
  for (const r of getThreadsState().records) if (!before.has(r.id)) addTranscript(r.id, false)
}

/**
 * Applies one host's thread list: its threads that are gone lose their transcripts, new ones start with
 * an empty one, the rest keep theirs. Returns the threads it took over from the last session's snapshot.
 */
export function applyThreadList(hostId: HostAddress, list: SessionInfo[]): ReadonlySet<string> {
  const before = getThreadsState().records.filter((r) => r.hostId === hostId).map((r) => r.id)
  const restored = applyRecords(hostId, list)
  const listed = new Set(list.flatMap((info) => (info.folderId === null ? [] : [info.id])))
  removeTranscripts(before.filter((id) => !listed.has(id)))
  for (const id of listed) addTranscript(id, false)
  return restored
}

/**
 * A thread this window just started (or forked, or resumed); `loaded` when its transcript is all here.
 * Like session-store's addSession, it replaces any thread with its id, transcript included.
 */
export function addThread(record: ThreadRecord, loaded: boolean): void {
  addRecord(record)
  removeTranscripts([record.id])
  addTranscript(record.id, loaded)
}

/** Drops threads from the list, with their transcripts. */
export function removeThreads(ids: ReadonlySet<string>): void {
  if (ids.size === 0) return
  removeRecords(ids)
  removeTranscripts(ids)
}

/** Changes a thread's transcript; never its record. */
export function updateTranscript(id: string, change: (items: ThreadItem[]) => ThreadItem[]): void {
  updateTranscriptItems(id, change)
}

/** A replay rebuilds the transcript in one write (transcript-store's loadTranscriptItems). */
export function loadTranscript(id: string, rebuild: (kept: ThreadItem[]) => ThreadItem[]): void {
  loadTranscriptItems(id, rebuild)
}

/** Streamed chunks: their transcript changes are drawn once a frame, however many arrive in it. */
export function batchTranscriptChunks(apply: () => void): void {
  batchTranscriptsUntilFrame(apply)
}
