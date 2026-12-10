import type { ComputerUseHostStatus } from '@zomfy/protocol'
import type { HostId } from '@/daemon/hosts'
import { createExternalStore } from '@/stores/external-store'
import { requestAllowed, requestInstall, requestStatus } from '../api/computer-use'

// Each host's computer-use status (docs/specs/computer-use.md), asked when something shows it and
// after each change this window makes. `null` while asking; 'offline' when the host could not answer.

type Entry = ComputerUseHostStatus | null | 'offline'

const store = createExternalStore<Record<HostId, Entry>>({})
const asking = new Set<HostId>()

function set(hostId: HostId, entry: Entry): void {
  store.update((all) => ({ ...all, [hostId]: entry }))
}

/** Asks the host again; a second call while one is out waits for nothing. */
export function refreshComputerUse(hostId: HostId): void {
  if (asking.has(hostId)) return
  asking.add(hostId)
  if (store.get()[hostId] === undefined) set(hostId, null)
  void requestStatus(hostId)
    .then((status) => set(hostId, status), () => set(hostId, 'offline'))
    .finally(() => asking.delete(hostId))
}

/** The host's status; asks for it the first time something reads it. */
export function useComputerUseStatus(hostId: HostId | null): Entry {
  const entry = store.use((all) => (hostId ? all[hostId] : undefined))
  if (hostId && entry === undefined) queueMicrotask(() => refreshComputerUse(hostId))
  return entry ?? null
}

export async function allowComputerUse(hostId: HostId, allowed: boolean): Promise<void> {
  set(hostId, await requestAllowed(hostId, allowed))
}

export async function installCuaDriver(hostId: HostId): Promise<void> {
  const current = store.get()[hostId]
  if (current && current !== 'offline') set(hostId, { ...current, install: { running: true, error: null } })
  try {
    set(hostId, await requestInstall(hostId))
  } catch (error) {
    if (current && current !== 'offline') set(hostId, { ...current, install: { running: false, error: error instanceof Error ? error.message : String(error) } })
  }
}
