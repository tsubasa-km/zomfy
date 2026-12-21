import { describe, expect, test } from 'bun:test'
import { hostedProjects as allProjects, hostedFolders, folderHost } from '../src/lib/host-lists.ts'

const allFolders = ({ hosts }: { hosts: Record<string, never> }) => hostedFolders(hosts)

const host = (id: string, folders: { id: string; projectId: string }[]) =>
  ({
    id,
    label: id,
    connection: { kind: 'connected' },
    harness: {
      projects: [{ id: `p-${id}`, name: 'app', path: '/app', kind: 'git' }],
      folders: folders.map((w) => ({ ...w, name: w.id, path: `/${w.id}`, isPrimary: true })),
      floatingFolderId: null
    }
  }) as never

describe('store lists', () => {
  // A store selector returning one of these must see the same object until the hosts change, or
  // React re-renders forever (error #185): the blank window a fresh WSL workspace caused.
  test('the same hosts give the same lists and items', () => {
    const hosts = { local: host('local', [{ id: 'w1', projectId: 'p-local' }]), 'wsl:Ubuntu': host('wsl:Ubuntu', [{ id: 'w2', projectId: 'p-wsl:Ubuntu' }]) }
    expect(allFolders({ hosts })).toBe(allFolders({ hosts }))
    expect(allFolders({ hosts }).find((w) => w.id === 'w2')).toBe(allFolders({ hosts }).find((w) => w.id === 'w2'))
    expect(allProjects(hosts)).toBe(allProjects(hosts))
    expect(allFolders({ hosts }).map((w) => w.hostId)).toEqual(['local', 'wsl:Ubuntu'])
  })

  test('changed hosts give new lists', () => {
    const hosts = { local: host('local', [{ id: 'w1', projectId: 'p-local' }]) }
    const next = { ...hosts, local: host('local', [{ id: 'w1', projectId: 'p-local' }, { id: 'w3', projectId: 'p-local' }]) }
    expect(allFolders({ hosts: next })).not.toBe(allFolders({ hosts }))
    expect(allFolders({ hosts: next })).toHaveLength(2)
  })

  test('every host’s floating folder is listed: each host names its own', () => {
    const floating = (id: string) =>
      ({ id, label: id, connection: { kind: 'connected' }, harness: { projects: [], folders: [{ id: `floating-${id}`, projectId: null, name: 'Floating workspace', path: '/home', isPrimary: false }], floatingFolderId: `floating-${id}` } }) as never
    const hosts = { local: floating('local'), 'wsl:Ubuntu': floating('wsl:Ubuntu') }
    expect(allFolders({ hosts }).map((w) => [w.id, w.hostId])).toEqual([['floating-local', 'local'], ['floating-wsl:Ubuntu', 'wsl:Ubuntu']])
    expect(folderHost(hosts, 'floating-wsl:Ubuntu')).toBe('wsl:Ubuntu')
  })

  test('a host whose state lacks a list reads as empty', () => {
    const hosts = { 'wsl:Old': { id: 'wsl:Old', label: 'Old', connection: { kind: 'connected' }, harness: {} } as never }
    expect(allFolders({ hosts })).toEqual([])
    expect(allProjects(hosts)).toEqual([])
  })
})

describe('workspaceHost', () => {
  const connecting = (id: string) => ({ id, label: id, connection: { kind: 'connecting' }, harness: null }) as never
  const offline = (id: string) => ({ id, label: id, connection: { kind: 'offline', reason: 'x' }, harness: null }) as never

  test('names the host that lists the workspace', () => {
    expect(folderHost({ local: host('local', []), 'ssh:box': host('ssh:box', [{ id: 'w1', projectId: 'p' }]) }, 'w1')).toBe('ssh:box')
  })

  test('waits on a host still connecting rather than falling back to this computer', () => {
    expect(folderHost({ local: host('local', []), 'ssh:box': connecting('ssh:box') }, 'w1')).toBe('pending')
  })

  test('no host once every host has listed or is offline', () => {
    expect(folderHost({ local: host('local', []), 'ssh:box': offline('ssh:box') }, 'w1')).toBeNull()
  })
})
