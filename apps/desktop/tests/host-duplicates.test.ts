import { describe, expect, test } from 'bun:test'
import { duplicateHosts } from '@/features/host-identity'

const host = (address: string, id: string, kind = 'connected') => ({
  id: address,
  connection: { kind },
  harness: { host: { id, label: address, platform: 'linux' } }
})

describe('two hosts with one id', () => {
  test('a copied home: the second host to report the id is the duplicate, named with the first', () => {
    const found = duplicateHosts([host('local', 'a'), host('ssh:box', 'a'), host('wsl:Ubuntu', 'b')])
    expect([...found]).toEqual([['ssh:box', 'local']])
  })

  test('only connected hosts count: an old snapshot may still say local', () => {
    expect(duplicateHosts([host('local', 'local'), host('ssh:box', 'local', 'offline')]).size).toBe(0)
    expect(duplicateHosts([host('local', 'a'), { id: 'ssh:box', connection: { kind: 'connecting' }, harness: null }]).size).toBe(0)
  })

  test('after New host id the two differ and nothing is flagged', () => {
    expect(duplicateHosts([host('local', 'a'), host('ssh:box', 'c')]).size).toBe(0)
  })
})
