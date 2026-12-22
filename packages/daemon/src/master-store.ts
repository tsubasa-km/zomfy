// The Master's record, `<home>/master.json` (docs/specs/master/overview.md#where-it-lives), and the
// access requests waiting for the person. Only the desktop computer's daemon keeps a Master; a WSL or
// SSH host's file holds none.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isChatAgentId, type AccessRequest, type ChatPermissionMode, type Master, type MasterAsker, type MasterNotice, type MasterSettings, type MasterSource } from '@zomfy/protocol'
import { limits, type Conversation, type HelloBot } from '@zomfy/relay-contract'

const SOURCES: readonly MasterSource[] = ['discord', 'slack', 'github', 'linear']
const PERMISSION_MODES: readonly string[] = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'] satisfies ChatPermissionMode[]

/** The handle the relay knows the Master by; a message needs none, as the Master is the deployment's default. */
export const MASTER_HANDLE = 'master'

/** The Master a host starts with when there was nothing to carry over. */
export const MASTER_DEFAULTS = {
  name: 'Master',
  avatar: null,
  agent: 'claude',
  model: null,
  // Others can ask the Master, so it asks for approval unless told otherwise (the person's decision).
  permissionMode: 'default',
  owner: {},
  askers: {},
  paused: false,
  conversationId: null
} as const satisfies Omit<Master, 'id' | 'homeFolderId' | 'createdAt'>

/** An access request as kept: with the conversation its source made, to tell the requester the answer. */
export type StoredAccessRequest = AccessRequest & { conversation?: Conversation }

/** The Master's fields as the migration from bots carries them, before its home is a folder of this host. */
export type MasterSeed = Omit<Master, 'homeFolderId' | 'conversationId'>

export interface SavedMaster {
  master: Master | null
  /** Set by the migration from bots (master-migration.ts) until the Master's home is registered. */
  seed?: MasterSeed
  /** Former bot homes to turn from projects into places of no project, by folder id, once the registry is up. */
  homesToLeave?: string[]
  accessRequests: StoredAccessRequest[]
  notices: MasterNotice[]
  /** When the bots of `bots.json` became this Master (docs/specs/master/overview.md#moving-to-one-master-in-one-step). */
  migratedFromBotsAt?: number
}

/** Notices kept for the person; the oldest go past this. */
const MAX_NOTICES = 50

export function masterPath(home: string): string {
  return join(home, 'master.json')
}

/** Throws the reason the Master's fields are not usable, as Settings → Master shows it. */
export function validateMasterFields(fields: MasterSettings & Pick<Master, 'name' | 'agent'>): void {
  if (!fields.name.trim()) throw new Error('Give the Master a name')
  if (!isChatAgentId(fields.agent)) throw new Error(`Unknown agent ${String(fields.agent)}`)
  if (fields.permissionMode !== undefined && !PERMISSION_MODES.includes(fields.permissionMode)) {
    throw new Error(`Unknown permission mode ${String(fields.permissionMode)}`)
  }
  for (const [source, list] of Object.entries(fields.askers ?? {})) {
    if (!SOURCES.includes(source as MasterSource)) throw new Error(`Unknown source ${source}`)
    if ((list ?? []).length > limits.maxMembersPerBot) throw new Error(`At most ${limits.maxMembersPerBot} people per source`)
    for (const asker of list ?? []) if (!asker.id?.trim()) throw new Error('Every person needs their id on the source')
  }
  for (const source of Object.keys(fields.owner ?? {})) {
    if (!SOURCES.includes(source as MasterSource)) throw new Error(`Unknown source ${source}`)
  }
}

export class MasterStore {
  private data: SavedMaster
  private readonly listeners = new Set<() => void>()

  constructor(private readonly path: string) {
    this.data = load(path)
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  get(): Master | null {
    return this.data.master
  }

  /** The Master when `id` is its id (the relay's `botId`); undefined for any other id. */
  byId(id: string): Master | undefined {
    return this.data.master?.id === id ? this.data.master : undefined
  }

  require(): Master {
    if (!this.data.master) throw new Error('This host has no Master')
    return this.data.master
  }

  /**
   * The Master with its home at `homeFolderId`: made from the migration's seed or the defaults when
   * there is none yet, and moved to that home when it was elsewhere. Saves only on a change.
   */
  ensure(homeFolderId: string, now = Date.now()): Master {
    const current = this.data.master
    if (current?.homeFolderId === homeFolderId) return current
    const master: Master = current
      ? { ...current, homeFolderId }
      : { ...MASTER_DEFAULTS, id: crypto.randomUUID(), createdAt: now, ...this.data.seed, homeFolderId }
    this.data.master = master
    delete this.data.seed
    this.save()
    return master
  }

  update(patch: MasterSettings): Master {
    const current = this.require()
    const next: Master = {
      ...current,
      ...patch,
      name: (patch.name ?? current.name).trim(),
      askers: patch.askers ? normalizeAskers(patch.askers) : current.askers,
      id: current.id,
      homeFolderId: current.homeFolderId,
      createdAt: current.createdAt,
      conversationId: current.conversationId
    }
    validateMasterFields(next)
    this.data.master = next
    this.save()
    return next
  }

  /** A paused Master refuses new requests; its running turns go on. */
  setPaused(paused: boolean): Master {
    const next = { ...this.require(), paused }
    this.data.master = next
    this.save()
    return next
  }

  setAskers(source: MasterSource, askers: MasterAsker[]): Master {
    return this.update({ askers: { ...this.require().askers, [source]: askers } })
  }

  /** The person's one conversation with the Master (docs/specs/master/overview.md#one-conversation). */
  setConversation(sessionId: string): Master {
    const next = { ...this.require(), conversationId: sessionId }
    this.data.master = next
    this.save()
    return next
  }

  /** The former bot homes still to leave their projects. */
  homesToLeave(): string[] {
    return this.data.homesToLeave ?? []
  }

  clearHomesToLeave(): void {
    if (!this.data.homesToLeave) return
    delete this.data.homesToLeave
    this.save()
  }

  accessRequests(): AccessRequest[] {
    return this.data.accessRequests.map(({ conversation: _conversation, ...request }) => request)
  }

  notices(): MasterNotice[] {
    return this.data.notices
  }

  /** A notice for the person; one per hook and condition, the newest kept. */
  addNotice(notice: Omit<MasterNotice, 'id'>): MasterNotice {
    const kept = this.data.notices.filter((n) => !(n.hookId === notice.hookId && n.condition === notice.condition))
    const added = { ...notice, id: crypto.randomUUID() }
    this.data.notices = [...kept, added].slice(-MAX_NOTICES)
    this.save()
    return added
  }

  dismissNotice(id: string): void {
    this.data.notices = this.data.notices.filter((n) => n.id !== id)
    this.save()
  }

  /** One request per person: a second one replaces the first. */
  addAccessRequest(request: Omit<StoredAccessRequest, 'id'>): AccessRequest {
    const kept = this.data.accessRequests.filter((r) => !(r.source === request.source && r.requester.id === request.requester.id))
    const added = { ...request, id: crypto.randomUUID() }
    this.data.accessRequests = [...kept, added]
    this.save()
    return added
  }

  /** Allow adds the requester to Who can ask as a member; either way the request goes. Returns the request. */
  answerAccessRequest(id: string, allow: boolean): StoredAccessRequest {
    const request = this.data.accessRequests.find((r) => r.id === id)
    if (!request) throw new Error('That access request was already answered')
    this.data.accessRequests = this.data.accessRequests.filter((r) => r.id !== id)
    const master = this.data.master
    if (allow && master) {
      const list = master.askers[request.source] ?? []
      if (!list.some((a) => a.id === request.requester.id) && master.owner[request.source] !== request.requester.id) {
        this.setAskers(request.source, [...list, { id: request.requester.id, name: request.requester.name, role: 'member' }])
        return request
      }
    }
    this.save()
    return request
  }

  private save() {
    mkdirSync(dirname(this.path), { recursive: true })
    const temp = `${this.path}.${process.pid}.tmp`
    writeFileSync(temp, JSON.stringify(this.data, null, 2))
    renameSync(temp, this.path)
    for (const listener of this.listeners) listener()
  }
}

function load(path: string): SavedMaster {
  if (!existsSync(path)) return { master: null, accessRequests: [], notices: [] }
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8')) as Partial<SavedMaster>
    return {
      // A record from before the one conversation has none yet.
      master: saved.master ? { ...saved.master, conversationId: saved.master.conversationId ?? null } : null,
      ...(saved.seed ? { seed: saved.seed } : {}),
      ...(saved.homesToLeave?.length ? { homesToLeave: saved.homesToLeave } : {}),
      accessRequests: saved.accessRequests ?? [],
      notices: saved.notices ?? [],
      ...(typeof saved.migratedFromBotsAt === 'number' ? { migratedFromBotsAt: saved.migratedFromBotsAt } : {})
    }
  } catch {
    return { master: null, accessRequests: [], notices: [] }
  }
}

function normalizeAskers(askers: MasterSettings['askers']): Master['askers'] {
  const out: Master['askers'] = {}
  for (const [source, list] of Object.entries(askers ?? {}) as [MasterSource, MasterAsker[] | undefined][]) {
    const seen = new Set<string>()
    out[source] = (list ?? [])
      .map((a) => ({ ...a, id: a.id.trim() }))
      .filter((a) => a.id && !seen.has(a.id) && seen.add(a.id))
  }
  return out
}

/**
 * The Master as `hello` announces it: the relay's one bot, its default, so a message that names no
 * handle goes to it (the relay contract keeps its names, docs/specs/master/overview.md decision 3).
 */
export function helloBot(master: Master): HelloBot {
  return {
    id: master.id,
    name: master.name,
    handle: MASTER_HANDLE,
    ...(master.avatar && master.avatar.length <= 2048 ? { avatar: master.avatar } : {}),
    agent: master.agent,
    paused: master.paused,
    owner: { ...master.owner },
    askers: Object.fromEntries(
      Object.entries(master.askers).map(([source, list]) => [source, (list ?? []).map((a) => ({ id: a.id, role: a.role }))])
    ),
    places: [],
    isDefault: true
  }
}
