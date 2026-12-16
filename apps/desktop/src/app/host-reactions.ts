// What happens to threads when a host goes or its workspaces change (plan step L14): session-store
// keeps the hosts, this coordinator prunes the threads that went with them, so the host code reads and
// writes no thread state (docs/refactor/to-be/design.md section 5). The threads live in features/threads.

import type { HarnessState } from '@zomfy/protocol'
import { batchUpdates, getState, removeHostEntry, updateHarnessState } from '@/session-store'
import { type HostAddress, LOCAL_HOST } from '@/daemon/hosts'
import { getThreads, placeOfThread, removeThreads, type ThreadRecord } from '@/features/threads'

/** Drops a disconnected host and everything of its from this window; reconnecting brings it back. */
export function forgetHost(id: HostAddress): void {
  if (id === LOCAL_HOST || !getState().hosts[id]) return
  batchUpdates(() => {
    removeHostEntry(id)
    removeThreads(new Set(getThreads().flatMap((s) => (placeOfThread(s).hostId === id ? [s.id] : []))))
  })
}

/** Applies a host's state; the threads of a workspace it no longer lists go with it. */
export function setHarnessState(hostId: HostAddress, harness: HarnessState): void {
  batchUpdates(() => {
    updateHarnessState(hostId, harness)
    const known = new Set(Object.values(getState().hosts).flatMap((h) => h.harness?.folders.map((w) => w.id) ?? []))
    // Tabs of a deleted workspace go with it; their daemon sessions are left idle.
    const gone = (s: ThreadRecord) => placeOfThread(s).hostId === hostId && !known.has(placeOfThread(s).folderId)
    removeThreads(new Set(getThreads().flatMap((s) => (gone(s) ? [s.id] : []))))
  })
}
