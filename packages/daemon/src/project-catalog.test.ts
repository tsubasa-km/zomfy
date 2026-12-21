import { describe, expect, test } from 'bun:test'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  cleanCatalog,
  detachLocation,
  diskFiles,
  fromLinks,
  placeLocation,
  ProjectCatalogStore,
  rekeyHost,
  renameProject,
  syncHost,
  type CatalogFiles
} from './project-catalog.ts'

const wsl = (projectId: string) => ({ hostId: 'wsl:Ubuntu', projectId })
const local = (projectId: string) => ({ hostId: 'local', projectId })

const home = join('home', 'zomfy')
const linksFile = join(home, 'project-links.json')
const catalogFile = join(home, 'project-catalog.json')

/** Files in memory, by path; `saved` is what they hold. */
function memoryFiles(initial: Record<string, string>): CatalogFiles & { saved: Record<string, string> } {
  const saved = { ...initial }
  return {
    saved,
    read: async (path) => saved[path] ?? null,
    write: async (path, text) => void (saved[path] = text),
    moveAside: async (path, to) => {
      saved[to] = saved[path]!
      delete saved[path]
    }
  }
}

describe('project catalog', () => {
  test('a host project the catalog lacks joins alone, under its location key', () => {
    expect(syncHost([], 'local', ['a', 'b'])).toEqual([
      { id: 'local:a', locations: [local('a')] },
      { id: 'local:b', locations: [local('b')] }
    ])
  })

  test('a gone project leaves its entry, and an entry left empty goes', () => {
    const catalog = [
      { id: 'x', locations: [local('a'), wsl('w')] },
      { id: 'local:b', locations: [local('b')] }
    ]
    expect(syncHost(catalog, 'local', [])).toEqual([{ id: 'x', locations: [wsl('w')] }])
  })

  test('a sync leaves other hosts alone', () => {
    const catalog = [{ id: 'x', locations: [local('a'), wsl('w')] }]
    expect(syncHost(catalog, 'wsl:Ubuntu', ['w'])).toEqual(catalog)
  })

  test('placing moves a location between entries', () => {
    const catalog = syncHost(syncHost([], 'local', ['a']), 'wsl:Ubuntu', ['w'])
    expect(placeLocation(catalog, 'local:a', wsl('w'))).toEqual([{ id: 'local:a', locations: [local('a'), wsl('w')] }])
    expect(() => placeLocation(catalog, 'nope', wsl('w'))).toThrow()
  })

  test('detaching gives a location its own entry, with a fresh id when its key is taken', () => {
    const catalog = [{ id: 'local:a', locations: [local('a'), wsl('w')] }]
    expect(detachLocation(catalog, wsl('w'))).toEqual([
      { id: 'local:a', locations: [local('a')] },
      { id: 'wsl:Ubuntu:w', locations: [wsl('w')] }
    ])
    const [rest, alone] = detachLocation(catalog, local('a'))
    expect(rest).toEqual({ id: 'local:a', locations: [wsl('w')] })
    expect(alone!.id).not.toBe('local:a')
    expect(alone!.locations).toEqual([local('a')])
    expect(detachLocation([{ id: 'local:a', locations: [local('a')] }], local('a'))).toEqual([{ id: 'local:a', locations: [local('a')] }])
  })

  test('a name is set, kept through syncs, and taken away by an empty one', () => {
    const named = renameProject([{ id: 'x', locations: [local('a'), wsl('w')] }], 'x', '  Zomfy ')
    expect(named).toEqual([{ id: 'x', locations: [local('a'), wsl('w')], name: 'Zomfy' }])
    expect(syncHost(named, 'local', ['a'])[0]!.name).toBe('Zomfy')
    expect(renameProject(named, 'x', '')).toEqual([{ id: 'x', locations: [local('a'), wsl('w')] }])
    expect(renameProject(named, 'x', null)).toEqual([{ id: 'x', locations: [local('a'), wsl('w')] }])
    expect(() => renameProject(named, 'nope', 'Zomfy')).toThrow()
  })

  test("a host's first report rekeys its address to its id, keeping the person's grouping", () => {
    const catalog = [
      { id: 'local:a', locations: [local('a'), wsl('w')], name: 'Shop' },
      { id: 'local:b', locations: [local('b')] },
      // A sync by id that came before the report: the rekeyed location takes its place.
      { id: 'uuid-1:a', locations: [{ hostId: 'uuid-1', projectId: 'a' }] }
    ]
    expect(rekeyHost(catalog, 'local', 'uuid-1')).toEqual([
      { id: 'local:a', locations: [{ hostId: 'uuid-1', projectId: 'a' }, wsl('w')], name: 'Shop' },
      { id: 'local:b', locations: [{ hostId: 'uuid-1', projectId: 'b' }] }
    ])
    // Once done, nothing names the address any more: a second report changes nothing.
    const done = rekeyHost(catalog, 'local', 'uuid-1')
    expect(rekeyHost(done, 'local', 'uuid-1')).toBe(done)
  })

  test('a catalog file is cleaned of what does not fit', () => {
    expect(
      cleanCatalog([
        { id: 'x', locations: [local('a'), { hostId: 1 }], name: 'Zomfy' },
        { id: 'y', locations: [local('a'), wsl('w')], name: 3 },
        { id: 'x', locations: [wsl('v')] },
        { locations: [wsl('u')] },
        { id: 'z' },
        null
      ])
    ).toEqual([
      { id: 'x', locations: [local('a')], name: 'Zomfy' },
      { id: 'y', locations: [wsl('w')] }
    ])
    expect(() => cleanCatalog({})).toThrow()
  })

  test('links become entries, a host project in one only', () => {
    const links = [
      { id: 'l1', members: [local('a'), wsl('w')] },
      { id: 'l2', members: [wsl('w'), local('b')] },
      { id: 3, members: [] }
    ]
    expect(fromLinks(links)).toEqual([
      { id: 'l1', locations: [local('a'), wsl('w')] },
      { id: 'l2', locations: [local('b')] }
    ])
  })

  // The store's own logic runs against files in memory: on Windows, replacing a file just written can
  // wait seconds on whatever watches new files (docs/research/test-suite-audit.md), which says nothing
  // about the store. The disk itself is checked once, below.
  test('the store starts from project-links.json and writes its own file', async () => {
    const files = memoryFiles({ [linksFile]: JSON.stringify([{ id: 'l1', members: [local('a'), wsl('w')] }]) })
    const store = new ProjectCatalogStore(home, files)
    const [first, second] = await Promise.all([store.sync('local', ['a', 'b']), store.sync('wsl:Ubuntu', ['w', 'v'])])
    expect(first.changed).toBe(true)
    expect(second.catalog).toEqual([
      { id: 'l1', locations: [local('a'), wsl('w')] },
      { id: 'local:b', locations: [local('b')] },
      { id: 'wsl:Ubuntu:v', locations: [wsl('v')] }
    ])
    expect(JSON.parse(files.saved[catalogFile]!)).toEqual(second.catalog)
    expect((await store.sync('local', ['a', 'b'])).changed).toBe(false)
  })

  test('the links are read once: a catalog file written from them stays the source', async () => {
    const files = memoryFiles({ [linksFile]: JSON.stringify([{ id: 'l1', members: [local('a'), wsl('w')] }]) })
    expect(await new ProjectCatalogStore(home, files).list()).toEqual([{ id: 'l1', locations: [local('a'), wsl('w')] }])
    expect(JSON.parse(files.saved[catalogFile]!)).toEqual([{ id: 'l1', locations: [local('a'), wsl('w')] }])
    await new ProjectCatalogStore(home, files).detach(wsl('w'))
    expect((await new ProjectCatalogStore(home, files).list()).length).toBe(2)
  })

  test('an unreadable catalog file is kept aside, and the links are not read again', async () => {
    const files = memoryFiles({
      [linksFile]: JSON.stringify([{ id: 'l1', members: [local('a'), wsl('w')] }]),
      [catalogFile]: '{ not json'
    })
    expect(await new ProjectCatalogStore(home, files).list()).toEqual([])
    const aside = Object.keys(files.saved).filter((f) => f.startsWith(`${catalogFile}.unreadable-`))
    expect(aside.map((f) => files.saved[f])).toEqual(['{ not json'])
    expect(JSON.parse(files.saved[catalogFile]!)).toEqual([])
  })
})

describe('project catalog on disk', () => {
  // Real files, so this waits as long as the OS takes to replace one just written; under load that
  // has been seconds (docs/research/test-suite-audit.md), past the 5 s a file of plain logic keeps.
  test('a missing file reads as none; a write replaces it whole; a file moves aside', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'catalog-'))
    try {
      const file = join(dir, 'nested', 'project-catalog.json')
      expect(await diskFiles.read(file)).toBeNull()
      await diskFiles.write(file, '[1]')
      await diskFiles.write(file, '[2]')
      expect(await diskFiles.read(file)).toBe('[2]')
      await diskFiles.moveAside(file, `${file}.aside`)
      expect(await diskFiles.read(file)).toBeNull()
      expect(await readFile(`${file}.aside`, 'utf8')).toBe('[2]')
      expect(await readdir(join(dir, 'nested'))).toEqual(['project-catalog.json.aside'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
