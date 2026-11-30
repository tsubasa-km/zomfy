import { expect, test } from 'bun:test'
import { cloneUrlOf, locationForPick, locationOn, pickHost } from '../src/lib/thread-host.ts'

// docs/specs/projects-across-hosts.md

const here = { hostId: 'local', id: 'p1' }
const wsl = { hostId: 'wsl:Ubuntu', id: 'p2' }

test('a project picked keeps the chosen host when it is set up there, else the Default host, else its main location', () => {
  expect(locationForPick([here, wsl], 'wsl:Ubuntu', 'local')).toBe(wsl)
  expect(locationForPick([here, wsl], 'ssh:box', 'local')).toBe(here)
  expect(locationForPick([wsl, here], null, 'ssh:box')).toBe(wsl)
  expect(locationForPick([], 'local', 'local')).toBeNull()
})

test('picking a host picks the project there, or asks to set it up there; with no project it just picks the host', () => {
  expect(pickHost([here, wsl], 'wsl:Ubuntu')).toEqual({ kind: 'ready', location: wsl })
  expect(pickHost([here], 'wsl:Ubuntu')).toEqual({ kind: 'setup', hostId: 'wsl:Ubuntu' })
  expect(pickHost(null, 'wsl:Ubuntu')).toEqual({ kind: 'host', hostId: 'wsl:Ubuntu' })
  expect(locationOn([here], 'ssh:box')).toBeNull()
})

test("a project's remote clones over https", () => {
  expect(cloneUrlOf({ host: 'github.com', repo: 'acme/storefront' })).toBe('https://github.com/acme/storefront.git')
  expect(cloneUrlOf(null)).toBe('')
})
