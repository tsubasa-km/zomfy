import { isHostAddress, type CatalogProject, type HarnessState, type HostId, type ProjectLocation } from '@zomfy/protocol'
import { type HostAddress, LOCAL_HOST } from './hosts'

// Which daemon is which (docs/specs/shared-host-identity.md): the desktop reaches hosts by address
// and keeps its own state that way; what it shares (the project catalog, the Inbox's links) names
// them by id (decision 1). A host's id is in its state, which its snapshot keeps for an offline
// host. A snapshot from before host ids holds 'local' or 'wsl:<distro>' there: that is no id.

interface HostLike {
  harness: Pick<HarnessState, 'host'> | null
}
type Hosts = Readonly<Record<HostAddress, HostLike | undefined>>

/** The id of the host at `address`; null while it is not known. */
export function hostIdOf(address: HostAddress, hosts: Hosts): HostId | null {
  const id = hosts[address]?.harness?.host.id
  return id && !isHostAddress(id) ? id : null
}

/** What to name the host at `address` by in shared data: its id, or its address while that is not known. */
export const sharedHostId = (address: HostAddress, hosts: Hosts): string => hostIdOf(address, hosts) ?? address

/** The address of the host with `id`; null when no host here has it. */
export function addressOf(id: HostId, hosts: Hosts): HostAddress | null {
  if (isHostAddress(id)) return null
  for (const [address, host] of Object.entries(hosts)) if (host?.harness?.host.id === id) return address
  return null
}

/** Every known host's id against its address, in one string: unchanged while no host's id changes. */
export function hostIdsKey(hosts: Hosts): string {
  return Object.keys(hosts)
    .sort()
    .map((address) => `${address}=${hostIdOf(address, hosts) ?? ''}`)
    .join('\n')
}

/**
 * A location as the desktop keeps it, by address. One the catalog still holds by address (its host
 * not reported since the upgrade) is one already; one of a host not here keeps its id.
 */
export function locationByAddress(location: ProjectLocation, hosts: Hosts): ProjectLocation {
  const address = addressOf(location.hostId, hosts)
  return address ? { hostId: address, projectId: location.projectId } : location
}

/** A location as the catalog keeps it, by id; by address while that host's id is not known here yet. */
export const locationById = (location: ProjectLocation, hosts: Hosts): ProjectLocation => ({
  hostId: sharedHostId(location.hostId, hosts),
  projectId: location.projectId
})

/** The catalog as the desktop reads it: every location by address. */
export function catalogByAddress(catalog: readonly CatalogProject[], hosts: Hosts): CatalogProject[] {
  return catalog.map((entry) => ({ ...entry, locations: entry.locations.map((l) => locationByAddress(l, hosts)) }))
}

interface ConnectedLike extends HostLike {
  id: HostAddress
  connection: { kind: string }
}

/** This computer first, then by address: the same host is the duplicate wherever it is asked. */
const order = (a: ConnectedLike, b: ConnectedLike) => (a.id === LOCAL_HOST ? -1 : b.id === LOCAL_HOST ? 1 : a.id.localeCompare(b.id))

/**
 * Two hosts with one id (decision 6): a home copied to another machine keeps the original's id.
 * Each connected host that reports an id an earlier one already reported, with that earlier host.
 * Only connected hosts count: an old snapshot's id may still read 'local'.
 */
export function duplicateHosts(hosts: readonly ConnectedLike[]): Map<HostAddress, HostAddress> {
  const first = new Map<string, HostAddress>()
  const duplicates = new Map<HostAddress, HostAddress>()
  for (const host of [...hosts].sort(order)) {
    if (host.connection.kind !== 'connected' || !host.harness) continue
    const owner = first.get(host.harness.host.id)
    if (owner === undefined) first.set(host.harness.host.id, host.id)
    else duplicates.set(host.id, owner)
  }
  return duplicates
}
