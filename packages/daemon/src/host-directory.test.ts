import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HARNESS_METHODS, HOST_DIRECTORY_NOTIFICATIONS, PROJECT_CATALOG_NOTIFICATIONS, TODO_NOTIFICATIONS, type HostReport, type TodoItem } from '@zomfy/protocol'
import { registerHostDirectoryHandlers } from './handlers/host-directory-handlers.ts'
import type { HandlerContext } from './handlers/handler-context.ts'
import { directoryOf, HostDirectoryStore, sharesId, withReport } from './host-directory.ts'
import { ProjectCatalogStore } from './project-catalog.ts'
import { TodoStore } from './todo-store.ts'

// docs/specs/shared-host-identity.md, change 2, on temporary homes only.

const homes: string[] = []
afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true, maxRetries: 5 })
})
async function tempHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'host-directory-'))
  homes.push(home)
  return home
}

const report = (address: string, id: string, label = address): HostReport => ({ id, address, label, platform: 'linux' })

describe('the host directory', () => {
  test('a report adds or replaces its address; anyone may read it without addresses', () => {
    const one = withReport([], report('local', 'id-1', 'Windows'))
    expect(one.changed).toBe(true)
    const two = withReport(one.hosts, report('ssh:build@box:2222', 'id-2', 'SSH: build@box:2222'))
    expect(withReport(two.hosts, report('ssh:build@box:2222', 'id-2', 'SSH: build@box:2222')).changed).toBe(false)
    const renewed = withReport(two.hosts, report('ssh:build@box:2222', 'id-3', 'SSH: build@box:2222'))
    expect(renewed.hosts.map((h) => h.id)).toEqual(['id-1', 'id-3'])
    // An SSH host's label is its address: anyone reading the directory gets its host name alone.
    expect(directoryOf(renewed.hosts)).toEqual([
      { id: 'id-1', label: 'Windows', platform: 'linux', kind: 'local' },
      { id: 'id-3', label: 'box', platform: 'linux', kind: 'ssh' }
    ])
    expect(JSON.stringify(directoryOf(renewed.hosts))).not.toMatch(/build@|2222/)
    expect(directoryOf([report('ssh:alias', 'id-4', 'SSH: alias')])[0]!.label).toBe('alias')
  })

  test('a copied home: two addresses with one id are listed once and flagged', () => {
    const { hosts } = withReport(withReport([], report('local', 'same')).hosts, report('ssh:copy', 'same'))
    expect(sharesId(hosts, report('ssh:copy', 'same'))).toBe(true)
    expect(directoryOf(hosts)).toHaveLength(1)
  })
})

async function setup() {
  const home = await tempHome()
  await writeFile(
    join(home, 'project-catalog.json'),
    JSON.stringify([{ id: 'local:a', locations: [{ hostId: 'local', projectId: 'a' }, { hostId: 'wsl:Ubuntu', projectId: 'w' }] }])
  )
  const todos: TodoItem[] = [
    { id: 't1', text: 'Check the WSL chat', done: false, createdAt: 1, link: { hostId: 'wsl:Ubuntu', sessionId: 's1' } },
    { id: 't2', text: 'Own failed run', done: false, createdAt: 2, link: { hostId: 'local', folderId: 'f1' } }
  ]
  await writeFile(join(home, 'todos.json'), JSON.stringify(todos))
  const catalog = new ProjectCatalogStore(home)
  const todoStore = new TodoStore(home, () => 'local-id')
  const handlers = new Map<string, (params: unknown) => Promise<unknown>>()
  const heard: { method: string; params: unknown }[] = []
  const ctx = {
    handle: (method: string, run: (params: unknown) => Promise<unknown>) => void handlers.set(method, run),
    broadcast: (method: string, params: unknown) => void heard.push({ method, params }),
    catalog,
    todos: todoStore
  } as unknown as HandlerContext
  registerHostDirectoryHandlers(ctx, new HostDirectoryStore(home))
  return { home, catalog, todoStore, handlers, heard }
}

describe('the one-time rekey', () => {
  test("the daemon's own 'local' links take its id when the list is first read", async () => {
    const { todoStore, home } = await setup()
    expect((await todoStore.list()).find((t) => t.id === 't2')?.link?.hostId).toBe('local-id')
    expect(await readFile(join(home, 'todos.json'), 'utf8')).toContain('local-id')
  })

  test("a host's first report rekeys the catalog and the Inbox links naming its address, and every window hears it", async () => {
    const { catalog, todoStore, handlers, heard, home } = await setup()
    const listed = await handlers.get(HARNESS_METHODS.hostsReport)!(report('wsl:Ubuntu', 'wsl-id', 'WSL: Ubuntu'))
    expect(listed).toEqual([{ id: 'wsl-id', label: 'WSL: Ubuntu', platform: 'linux', kind: 'wsl' }])
    expect((await catalog.list())[0]!.locations).toEqual([
      { hostId: 'local', projectId: 'a' },
      { hostId: 'wsl-id', projectId: 'w' }
    ])
    expect((await todoStore.list()).find((t) => t.id === 't1')?.link).toEqual({ hostId: 'wsl-id', sessionId: 's1' })
    expect(heard.map((h) => h.method)).toEqual([
      PROJECT_CATALOG_NOTIFICATIONS.projectCatalogChanged,
      TODO_NOTIFICATIONS.todosChanged,
      HOST_DIRECTORY_NOTIFICATIONS.hostsChanged
    ])
    expect(await readFile(join(home, 'host-directory.json'), 'utf8')).toContain('wsl:Ubuntu')

    // Reported again (each connect): nothing left to move, nothing to hear.
    heard.length = 0
    await handlers.get(HARNESS_METHODS.hostsReport)!(report('wsl:Ubuntu', 'wsl-id', 'WSL: Ubuntu'))
    expect(heard).toEqual([])
  })

  test('a host whose id another address reports (a copied home) is never rekeyed onto', async () => {
    const { catalog, handlers } = await setup()
    await handlers.get(HARNESS_METHODS.hostsReport)!(report('local', 'same'))
    await handlers.get(HARNESS_METHODS.hostsReport)!(report('wsl:Ubuntu', 'same'))
    expect((await catalog.list())[0]!.locations).toEqual([
      { hostId: 'same', projectId: 'a' },
      { hostId: 'wsl:Ubuntu', projectId: 'w' }
    ])
    expect(await handlers.get(HARNESS_METHODS.hostsList)!({})).toHaveLength(1)
  })
})
