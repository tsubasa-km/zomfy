import { describe, expect, test } from 'bun:test'
import type { CatalogProject } from '@zomfy/protocol'
import { addressOf, catalogByAddress, hostIdOf, hostIdsKey, locationById } from '@/daemon/host-ids'

// docs/specs/shared-host-identity.md, change 2: the desktop reads the catalog by address and writes
// it by id, from each host's state (kept by its snapshot while it is offline).

const state = (id: string) => ({ harness: { host: { id, label: id, platform: 'linux' } } })
const hosts = {
  local: state('local-id'),
  'wsl:Ubuntu': state('wsl-id'),
  // A snapshot saved before host ids: its 'id' is the old address, which is no id.
  'ssh:box': state('local')
}

describe('host ids and addresses', () => {
  test("a host's id is in its state; a snapshot from before host ids has none", () => {
    expect(hostIdOf('wsl:Ubuntu', hosts)).toBe('wsl-id')
    expect(hostIdOf('ssh:box', hosts)).toBeNull()
    expect(hostIdOf('ssh:gone', hosts)).toBeNull()
    expect(addressOf('wsl-id', hosts)).toBe('wsl:Ubuntu')
    expect(addressOf('local', hosts)).toBeNull()
  })

  test('the catalog reads by address: by id, a location not rekeyed yet, a host not here', () => {
    const catalog: CatalogProject[] = [
      {
        id: 'local:a',
        locations: [
          { hostId: 'local-id', projectId: 'a' },
          { hostId: 'ssh:box', projectId: 'b' },
          { hostId: 'other-desktops-host', projectId: 'c' }
        ]
      }
    ]
    expect(catalogByAddress(catalog, hosts)[0]!.locations).toEqual([
      { hostId: 'local', projectId: 'a' },
      { hostId: 'ssh:box', projectId: 'b' },
      { hostId: 'other-desktops-host', projectId: 'c' }
    ])
  })

  test('a location is written by id, by address only while its host has not told its id', () => {
    expect(locationById({ hostId: 'wsl:Ubuntu', projectId: 'w' }, hosts)).toEqual({ hostId: 'wsl-id', projectId: 'w' })
    expect(locationById({ hostId: 'ssh:box', projectId: 'b' }, hosts)).toEqual({ hostId: 'ssh:box', projectId: 'b' })
  })

  test("the key changes only when a host's id does", () => {
    expect(hostIdsKey(hosts)).toBe(hostIdsKey({ ...hosts }))
    expect(hostIdsKey(hosts)).not.toBe(hostIdsKey({ ...hosts, 'ssh:box': state('ssh-id') }))
  })
})
