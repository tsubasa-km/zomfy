import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { HostId, TodoItem } from '@zomfy/protocol'
import { HARNESS_HOME } from './harness-home.ts'

/** Links to the host `from` name `to` instead; the same list when none did. */
export function rekeyTodos(items: TodoItem[], from: string, to: HostId): TodoItem[] {
  if (!items.some((t) => t.link?.hostId === from)) return items
  return items.map((t) => (t.link?.hostId === from ? { ...t, link: { ...t.link, hostId: to } } : t))
}

/**
 * The person's todo list. Windows keep it on this computer's daemon; other hosts' hold what their own
 * workflows hand over. Links name hosts by id (docs/specs/shared-host-identity.md).
 */
export class TodoStore {
  private items: Promise<TodoItem[]> | null = null
  private writes: Promise<unknown> = Promise.resolve()

  /** `home` is for tests, which must never write the person's own list; `hostId` is this host's id. */
  constructor(
    private readonly home: string = HARNESS_HOME,
    private readonly hostId: () => HostId
  ) {}

  private get file(): string {
    return join(this.home, 'todos.json')
  }

  list(): Promise<TodoItem[]> {
    this.items ??= readFile(this.file, 'utf8')
      .then(async (text) => {
        const parsed: unknown = JSON.parse(text)
        const items = Array.isArray(parsed) ? (parsed as TodoItem[]) : []
        // Once: this host's own links, written as 'local' before host ids, take its id.
        const own = rekeyTodos(items, 'local', this.hostId())
        if (own !== items) await this.persist(own)
        return own
      })
      .catch(() => [])
    return this.items
  }

  /** Links naming the address `from` take the host id `to` (the host was first reported); whether any did. */
  async rekey(from: string, to: HostId): Promise<boolean> {
    const list = await this.list()
    const next = rekeyTodos(list, from, to)
    if (next === list) return false
    await this.write(next)
    return true
  }

  async add(fields: Pick<TodoItem, 'text' | 'link' | 'fromAgent'>): Promise<TodoItem> {
    const text = fields.text?.trim()
    if (!text) throw new Error('A todo needs text')
    const item: TodoItem = {
      id: crypto.randomUUID(),
      text,
      done: false,
      createdAt: Date.now(),
      ...(fields.link ? { link: fields.link } : {}),
      ...(fields.fromAgent ? { fromAgent: fields.fromAgent } : {})
    }
    await this.write([...(await this.list()), item])
    return item
  }

  async update(id: string, patch: Partial<Pick<TodoItem, 'text' | 'done'>> & { link?: TodoItem['link'] | null }): Promise<TodoItem> {
    const list = await this.list()
    const current = list.find((t) => t.id === id)
    if (!current) throw new Error(`Unknown todo ${id}`)
    const { link, ...rest } = patch
    const next: TodoItem = { ...current, ...rest }
    if (link === null) delete next.link
    else if (link) next.link = link
    if (patch.done !== undefined) {
      if (patch.done) next.doneAt = Date.now()
      else delete next.doneAt
    }
    await this.write(list.map((t) => (t.id === id ? next : t)))
    return next
  }

  async remove(id: string): Promise<void> {
    await this.write((await this.list()).filter((t) => t.id !== id))
  }

  private async write(list: TodoItem[]): Promise<void> {
    this.items = Promise.resolve(list)
    await this.persist(list)
  }

  /** Serialized so an older list never lands after a newer one. */
  private async persist(list: TodoItem[]): Promise<void> {
    this.writes = this.writes.then(async () => {
      await mkdir(this.home, { recursive: true })
      const temp = `${this.file}.tmp`
      await writeFile(temp, JSON.stringify(list, null, 2))
      await rename(temp, this.file)
    })
    await this.writes
  }
}
