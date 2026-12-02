import { describe, expect, test } from 'bun:test'
import type { CatalogProject, ProjectLocation } from '@zomfy/protocol'
import { remoteJoins, remoteKey } from '../src/lib/catalog-remote-match'

const at = (hostId: string, projectId: string): ProjectLocation => ({ hostId, projectId })
const alone = (...locations: ProjectLocation[]): CatalogProject[] => locations.map((l) => ({ id: `${l.hostId}:${l.projectId}`, locations: [l] }))
const repo = remoteKey({ provider: 'github', host: 'github.com', repo: 'Acme/Shop' })

describe('remoteJoins', () => {
  test('a clone of the same repository on another host joins the first host’s project', () => {
    const local = at('local', 'a')
    const wsl = at('wsl:Ubuntu', 'b')
    const remotes = new Map([
      ['local:a', repo],
      ['wsl:Ubuntu:b', repo]
    ])
    expect(remoteJoins(alone(local, wsl), [local, wsl], remotes, new Set())).toEqual([{ to: local, location: wsl }])
  })

  test('remotes are compared without case', () => {
    expect(remoteKey({ provider: 'github', host: 'GitHub.com', repo: 'acme/shop' })).toBe(repo)
  })

  test('a location looked at before stays where it is, so a detach sticks', () => {
    const local = at('local', 'a')
    const wsl = at('wsl:Ubuntu', 'b')
    const remotes = new Map([
      ['local:a', repo],
      ['wsl:Ubuntu:b', repo]
    ])
    expect(remoteJoins(alone(local, wsl), [local, wsl], remotes, new Set(['local:a', 'wsl:Ubuntu:b']))).toEqual([])
  })

  test('never two locations on one host, and never a location already in a project of several', () => {
    const one = at('local', 'a')
    const two = at('local', 'b')
    const ssh = at('ssh:box', 'c')
    const wsl = at('wsl:Ubuntu', 'd')
    const remotes = new Map([
      ['local:a', repo],
      ['local:b', repo],
      ['ssh:box:c', repo],
      ['wsl:Ubuntu:d', repo]
    ])
    const catalog: CatalogProject[] = [...alone(one, two), { id: 'x', locations: [ssh, wsl] }]
    // b is on a's host; c and d are already one project of two.
    expect(remoteJoins(catalog, [one, two, ssh, wsl], remotes, new Set())).toEqual([])
  })

  test('different remotes, or none, do not join', () => {
    const local = at('local', 'a')
    const wsl = at('wsl:Ubuntu', 'b')
    const ssh = at('ssh:box', 'c')
    const remotes = new Map([
      ['local:a', repo],
      ['wsl:Ubuntu:b', 'github:github.com/acme/other']
    ])
    expect(remoteJoins(alone(local, wsl, ssh), [local, wsl, ssh], remotes, new Set())).toEqual([])
  })

  test('a third host joins the project the second already joined', () => {
    const local = at('local', 'a')
    const wsl = at('wsl:Ubuntu', 'b')
    const ssh = at('ssh:box', 'c')
    const remotes = new Map([
      ['local:a', repo],
      ['wsl:Ubuntu:b', repo],
      ['ssh:box:c', repo]
    ])
    expect(remoteJoins(alone(local, wsl, ssh), [local, wsl, ssh], remotes, new Set())).toEqual([
      { to: local, location: wsl },
      { to: local, location: ssh }
    ])
  })

  test('a host listed first joins one listed later that was settled before it connected', () => {
    const ssh = at('ssh:alpha', 'a')
    const wsl = at('wsl:Ubuntu', 'b')
    const remotes = new Map([
      ['ssh:alpha:a', repo],
      ['wsl:Ubuntu:b', repo]
    ])
    expect(remoteJoins(alone(ssh, wsl), [ssh, wsl], remotes, new Set(['wsl:Ubuntu:b']))).toEqual([{ to: wsl, location: ssh }])
  })
})
