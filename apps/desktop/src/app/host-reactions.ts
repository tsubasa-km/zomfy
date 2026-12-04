// What happens to threads when a host goes or its workspaces change (plan step L14): session-store
// keeps the hosts, this coordinator prunes the threads that went with them, so the host code reads and
// writes no thread state (docs/refactor/to-be/design.md section 5). The threads live in features/threads.

import type { HarnessState } from '@zomfy/protocol'
import { batchUpdates, getState, removeHostEntry, updateHarnessState } from '@/session-store'
import { type HostId, LOCAL_HOST } from '@/features/projects'
import { getThreads, removeThreads } from '@/features/threads'

/** Drops a disconnected host and everything of its from this window; reconnecting brings it back. */
export function forgetHost(id: HostId): void {
  if (id === LOCAL_HOST || !getState().hosts[id]) return
  batchUpdates(() => {
    removeHostEntry(id)
    removeThreads(new Set(getThreads().flatMap((s) => (s.hostId === id ? [s.id] : []))))
  })
}

/** Applies a host's state; the threads of a workspace it no longer lists go with it. */
export function setHarnessState(hostId: HostId, harness: HarnessState): void {
  batchUpdates(() => {
    updateHarnessState(hostId, harness)
    const known = new Set(Object.values(getState().hosts).flatMap((h) => h.harness?.workspaces.map((w) => w.id) ?? []))
    // Tabs of a deleted workspace go with it; their daemon sessions are left idle.
    removeThreads(new Set(getThreads().flatMap((s) => (s.hostId === hostId && !known.has(s.workspaceId) ? [s.id] : []))))
  })
}
