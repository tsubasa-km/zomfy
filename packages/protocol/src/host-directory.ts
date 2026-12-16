// The host directory (docs/specs/shared-host-identity.md): the hosts the desktop knows, kept by its
// own daemon. The desktop reports each host it connects to, by its id and the address it reaches it
// at; the first report of an address rekeys the project catalog's locations and the Inbox's links
// that still name that address, once. Phones read the directory without addresses.

import type { HostId } from './folders'

/** What kind of machine a host is, for its icon: the desktop's own, a WSL distro, an SSH host. */
export type HostKind = 'local' | 'wsl' | 'ssh'

/** A host as the desktop reports it to its own daemon. */
export interface HostReport {
  id: HostId
  /** How the desktop reaches it: 'local', 'wsl:<distro>', 'ssh:<target>'. */
  address: string
  label: string
  platform: string
}

/** A host as anyone may read it: never its address, which for SSH is the person's infrastructure. */
export interface DirectoryHost {
  id: HostId
  label: string
  platform: string
  kind: HostKind
}

/** The kind an address names. */
export const hostKindOf = (address: string): HostKind => (address.startsWith('wsl:') ? 'wsl' : address.startsWith('ssh:') ? 'ssh' : 'local')

/**
 * Whether a stored host value is still a desktop address from before host ids (a catalog location
 * or an Inbox link not rekeyed yet, because its host has not been reported since the upgrade).
 */
export const isHostAddress = (value: string): boolean => value === 'local' || value.startsWith('wsl:') || value.startsWith('ssh:')

export const HOST_DIRECTORY_METHODS = {
  hostsReport: '_harness/hosts/report',
  hostsList: '_harness/hosts/list'
} as const

export const HOST_DIRECTORY_NOTIFICATIONS = {
  /** The directory changed: every client hears the list, without addresses. */
  hostsChanged: '_harness/hosts/changed'
} as const

export interface HostDirectoryRequests {
  [HOST_DIRECTORY_METHODS.hostsReport]: { params: HostReport; result: DirectoryHost[] }
  [HOST_DIRECTORY_METHODS.hostsList]: { params: Record<string, never>; result: DirectoryHost[] }
}
