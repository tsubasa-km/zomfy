import { useEffect, useState } from 'react'
import { HARNESS_METHODS, type HostingAccount, type HostingAccountRef } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { getState, selectTerminal, useStore } from '@/session-store'
import { setTerminals } from '@/app/terminals'
import type { HostAddress } from '@/daemon/hosts'
// The desktop's side of per-project accounts (docs/specs/project-hosting-accounts.md): the accounts
// a host's daemon lists, which of them fit a remote, and the Select's value for each.

export interface HostAccounts {
  /** null while loading; empty when the request failed. */
  accounts: HostingAccount[] | null
  cli: { gh: boolean; glab: boolean } | null
}

const cache = new Map<HostAddress, HostAccounts>()
const listeners = new Set<() => void>()

export async function loadHostAccounts(hostId: HostAddress, force = false): Promise<HostAccounts> {
  try {
    const { accounts, cli } = await harnessRequest(HARNESS_METHODS.hostingAccounts, force ? { force: true } : {}, hostId)
    cache.set(hostId, { accounts, cli })
  } catch {
    // The host could not be asked (it went away): no accounts to offer.
    cache.set(hostId, { accounts: [], cli: null })
  }
  for (const listener of listeners) listener()
  return cache.get(hostId)!
}

/** The host's accounts, loaded once per window and on `reload`. */
export function useHostAccounts(hostId: HostAddress | null, enabled = true): HostAccounts & { reload: () => Promise<void> } {
  const [, tick] = useState(0)
  useEffect(() => {
    const listener = () => tick((n) => n + 1)
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, [])
  const connected = useStore((s) => !!hostId && s.hosts[hostId]?.connection.kind === 'connected')
  useEffect(() => {
    if (hostId && enabled && connected && !cache.has(hostId)) void loadHostAccounts(hostId)
  }, [hostId, enabled, connected])
  const entry = hostId ? cache.get(hostId) : undefined
  return {
    accounts: entry?.accounts ?? null,
    cli: entry?.cli ?? null,
    reload: async () => {
      if (hostId) await loadHostAccounts(hostId, true)
    }
  }
}

/** A terminal tab on the host running the CLI's own login; returns its id. */
export async function openAccountLogin(hostId: HostAddress, provider: HostingAccountRef['provider'], host: string, folderId?: string): Promise<string> {
  const info = await harnessRequest(HARNESS_METHODS.hostingAccountLogin, { provider, host, ...(folderId ? { folderId } : {}) }, hostId)
  const others = getState().terminals.filter((t) => t.hostId === hostId && t.id !== info.id)
  setTerminals(hostId, [...others, info])
  selectTerminal(info.id)
  return info.id
}
