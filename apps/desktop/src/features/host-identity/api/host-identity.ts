import { HARNESS_METHODS, type HostInfo } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'

// The daemon's host-id method (docs/specs/shared-host-identity.md). Its new state reaches every
// window as _harness/state/changed.

export function requestNewHostId(address: HostAddress): Promise<HostInfo> {
  return harnessRequest(HARNESS_METHODS.hostRenewId, {}, address)
}
