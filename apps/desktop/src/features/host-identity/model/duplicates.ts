import type { HarnessState } from '@zomfy/protocol'
import type { HostAddress } from '@/daemon/hosts'

// Two hosts with one id (docs/specs/shared-host-identity.md, decision 6): a daemon home copied to
// another machine keeps the original's id, so two addresses report one host. Only connected hosts
// count: an id from a snapshot saved before an upgrade may still read 'local' or 'wsl:<distro>'.

interface HostLike {
  id: HostAddress
  connection: { kind: string }
  harness: Pick<HarnessState, 'host'> | null
}

/** Each host that reports an id an earlier one already reported (in the given order), with that earlier host. */
export function duplicateHosts(hosts: readonly HostLike[]): Map<HostAddress, HostAddress> {
  const first = new Map<string, HostAddress>()
  const duplicates = new Map<HostAddress, HostAddress>()
  for (const host of hosts) {
    if (host.connection.kind !== 'connected' || !host.harness) continue
    const owner = first.get(host.harness.host.id)
    if (owner === undefined) first.set(host.harness.host.id, host.id)
    else duplicates.set(host.id, owner)
  }
  return duplicates
}
