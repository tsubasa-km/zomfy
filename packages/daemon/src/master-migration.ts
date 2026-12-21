// The one step from bots to one Master (docs/specs/master/overview.md#moving-to-one-master-in-one-step),
// run before any store loads while `bots.json` is still there. The desktop computer's daemon picks the
// Master's settings from its bots, makes the Master's home from the chosen bot's files and keeps the
// others' under `knowledge/former-bots/`, and retargets chats, automations, relay conversation links and
// phones. A WSL or SSH daemon (`remoteHost`) keeps no Master: its bot automations are turned off with a
// to-do for the person. Either way the old bot homes Zomfy made point at the Master, a repository home
// loses Zomfy's `.zomfy-bot/` and `bot.json`, and `bots.json` is kept once as `bots.json.migrated`.
// Every file it rewrites is kept beside it as `<file>.before-master`; nothing reads the old shape after.

import { constants, existsSync } from 'node:fs'
import { copyFile, cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { formerHomeRules } from './master-home.ts'
import { masterPath, MASTER_DEFAULTS, type MasterSeed, type SavedMaster } from './master-store.ts'

type Json = Record<string, unknown>

/** A bot as `bots.json` kept it (its protocol type is gone). */
export interface OldBot {
  id: string
  name: string
  handle: string
  avatar?: string | null
  agent?: string
  model?: string | null
  permissionMode?: string
  homeFolderId: string
  owner?: Record<string, string>
  askers?: Record<string, { id: string; name?: string; role: 'owner' | 'member' }[]>
  paused?: boolean
  createdAt?: number
  isDefault?: boolean
  manager?: boolean
}

interface OldBotsFile {
  bots?: OldBot[]
  accessRequests?: (Json & { botId?: string })[]
  notices?: (Json & { botId?: string })[]
  homesLeftProjectsAt?: number
}

/** The name the master bot was seeded with: a Master that kept it is called `Master`. */
const SEEDED_NAME = 'Zomfy'
const SEEDED_HANDLE = 'zomfy'
/** The first line of the rules Zomfy wrote for a bot, so a home's AGENTS.md is known to be Zomfy's. */
const OLD_MARK = '<!-- Written by Zomfy for this bot;'
const SIDE_DIR = '.zomfy-bot'

/** The bot whose settings the Master takes: the seeded master, else the default, else the oldest. */
export function chooseBot(bots: readonly OldBot[]): OldBot | null {
  return (
    bots.find((b) => b.manager && b.handle === SEEDED_HANDLE) ??
    bots.find((b) => b.isDefault) ??
    [...bots].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))[0] ??
    null
  )
}

/** Every bot's askers per source, once per person; an owner on any bot stays an owner. */
export function mergeAskers(bots: readonly OldBot[]): MasterSeed['askers'] {
  const out: Record<string, { id: string; name?: string; role: 'owner' | 'member' }[]> = {}
  for (const bot of bots) {
    for (const [source, list] of Object.entries(bot.askers ?? {})) {
      const merged = (out[source] ??= [])
      for (const asker of list ?? []) {
        const same = merged.find((a) => a.id === asker.id)
        if (!same) merged.push({ ...asker })
        else if (asker.role === 'owner') same.role = 'owner'
      }
    }
  }
  return out as MasterSeed['askers']
}

/** The Master's fields from the bots; the chosen bot's id is kept, so the relay's links and rules still name it. */
export function masterSeed(bots: readonly OldBot[], now: number): MasterSeed | null {
  const chosen = chooseBot(bots)
  if (!chosen) return null
  const owner: Record<string, string> = {}
  for (const bot of [chosen, ...bots]) for (const [source, id] of Object.entries(bot.owner ?? {})) owner[source] ??= id
  return {
    ...MASTER_DEFAULTS,
    id: chosen.id,
    name: chosen.manager && chosen.name === SEEDED_NAME ? MASTER_DEFAULTS.name : chosen.name,
    avatar: chosen.avatar ?? null,
    agent: (chosen.agent ?? MASTER_DEFAULTS.agent) as MasterSeed['agent'],
    model: chosen.model ?? null,
    permissionMode: (chosen.permissionMode ?? MASTER_DEFAULTS.permissionMode) as MasterSeed['permissionMode'],
    owner,
    askers: mergeAskers(bots),
    paused: chosen.paused === true,
    createdAt: chosen.createdAt ?? now
  }
}

/** Chats with a bot as Master chats: `origin: 'master'`, `masterFrom`, no `botId`; null when none was a bot's. */
export function masterSessions(records: Json[]): Json[] | null {
  if (!records.some((r) => r.origin === 'bot' || 'botId' in r || 'botFrom' in r)) return null
  return records.map((record) => {
    const { botId: _botId, botFrom, ...rest } = record
    return {
      ...rest,
      ...(record.origin === 'bot' ? { origin: 'master' } : {}),
      ...(botFrom !== undefined ? { masterFrom: botFrom } : {})
    }
  })
}

/** Bot automations as the Master's; turned off where there is no Master. Null when none was a bot's. */
export function masterAutomations(stored: Json, keepOn: boolean): { stored: Json; turnedOff: number } | null {
  const list = Array.isArray(stored.automations) ? (stored.automations as Json[]) : []
  if (!list.some((a) => 'bot' in a)) return null
  let turnedOff = 0
  const automations = list.map((automation) => {
    if (!('bot' in automation)) return automation
    const { bot, ...rest } = automation
    const { botId: _botId, ...target } = (bot ?? {}) as Json
    if (keepOn || !rest.enabled) return { ...rest, master: target }
    turnedOff++
    return { ...rest, master: target, enabled: false, nextRunAt: null }
  })
  return { stored: { ...stored, automations }, turnedOff }
}

/** Relay conversation links all name the Master; null when they already do. */
export function masterLinks(links: Json[], masterId: string): Json[] | null {
  if (links.every((l) => l.botId === masterId)) return null
  return links.map((l) => ({ ...l, botId: masterId }))
}

/** Phones' `bots:read` scope and `bot` push kind as `master:read` and `master`; null when none had them. */
export function masterDevices(stored: Json): Json | null {
  const devices = Array.isArray(stored.devices) ? (stored.devices as Json[]) : []
  let changed = false
  const next = devices.map((device) => {
    const scopes = Array.isArray(device.scopes) ? (device.scopes as unknown[]) : []
    const push = device.push as { kinds?: unknown[] } | undefined
    if (!scopes.includes('bots:read') && !push?.kinds?.includes('bot')) return device
    changed = true
    return {
      ...device,
      scopes: scopes.map((s) => (s === 'bots:read' ? 'master:read' : s)),
      ...(push?.kinds ? { push: { ...push, kinds: push.kinds.map((k) => (k === 'bot' ? 'master' : k)) } } : {})
    }
  })
  return changed ? { ...stored, devices: next } : null
}

async function readJson<T>(path: string): Promise<T | null> {
  const text = await readFile(path, 'utf8').catch(() => null)
  if (text === null) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

/** Writes `next` over `path`, the old form kept once as `<path>.before-master`. */
async function rewrite(path: string, next: unknown): Promise<void> {
  await copyFile(path, `${path}.before-master`, constants.COPYFILE_EXCL).catch(() => undefined)
  await writeFile(path, JSON.stringify(next, null, 2))
}

async function copyIfMissing(from: string, to: string): Promise<void> {
  if (!existsSync(from) || existsSync(to)) return
  await mkdir(dirname(to), { recursive: true })
  await cp(from, to, { recursive: true, errorOnExist: false, force: false })
}

function under(root: string, path: string): boolean {
  const rel = relative(root, path)
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel)
}

export interface MasterMigrationOptions {
  /** Zomfy's home, `~/.zomfy`. */
  home: string
  /** The Master's home, `~/zomfy/master`; the old bot homes Zomfy made are in the `bots` folder beside it. */
  masterDir: string
  remoteHost: boolean
  log: (line: string) => void
  now?: number
}

/** Before any store loads: the bots of `bots.json` become the Master, once. */
export async function migrateBotsToMaster(options: MasterMigrationOptions): Promise<void> {
  const { home, masterDir, remoteHost, log } = options
  const now = options.now ?? Date.now()
  const botsFile = join(home, 'bots.json')
  const old = await readJson<OldBotsFile>(botsFile)
  if (!old) return
  const bots = old.bots ?? []
  const seed = remoteHost ? null : masterSeed(bots, now)
  const masterId = seed?.id ?? null
  const state = await readJson<{ folders?: { id: string; path: string }[] }>(join(home, 'state.json'))
  const pathOf = (folderId: string) => state?.folders?.find((f) => f.id === folderId)?.path ?? null
  const botsRoot = join(dirname(masterDir), 'bots')

  // The Master's home: the chosen bot's instructions and memory, the others' kept as knowledge.
  if (seed) {
    await mkdir(masterDir, { recursive: true })
    for (const bot of bots) {
      const path = pathOf(bot.homeFolderId)
      if (!path) continue
      if (bot.id === seed.id) {
        await copyIfMissing(join(path, 'SOUL.md'), join(masterDir, 'INSTRUCTIONS.md'))
        await copyIfMissing(join(path, 'MEMORY.md'), join(masterDir, 'MEMORY.md'))
        await copyIfMissing(join(path, 'memory'), join(masterDir, 'memory'))
      } else {
        const kept = join(masterDir, 'knowledge', 'former-bots', bot.handle)
        await copyIfMissing(join(path, 'SOUL.md'), join(kept, 'SOUL.md'))
        await copyIfMissing(join(path, 'MEMORY.md'), join(kept, 'MEMORY.md'))
      }
    }
  }

  // The old homes: Zomfy's files there point at the Master, or go from a repository the person chose.
  const homesToLeave: string[] = []
  for (const bot of bots) {
    const path = pathOf(bot.homeFolderId)
    if (!path || !existsSync(path)) continue
    await rm(join(path, 'bot.json'), { force: true })
    await rm(join(path, SIDE_DIR), { recursive: true, force: true })
    if (!under(botsRoot, path)) continue
    const agents = join(path, 'AGENTS.md')
    const text = await readFile(agents, 'utf8').catch(() => null)
    if (text?.startsWith(OLD_MARK)) await writeFile(agents, formerHomeRules(remoteHost ? null : masterDir))
    if (old.homesLeftProjectsAt === undefined) homesToLeave.push(bot.homeFolderId)
  }

  // Chats, automations, relay links and phones.
  const index = join(home, 'sessions', 'index.json')
  const records = await readJson<Json[]>(index)
  const sessions = Array.isArray(records) ? masterSessions(records) : null
  if (sessions) await rewrite(index, sessions)
  const automationsFile = join(home, 'automations', 'automations.json')
  const storedAutomations = await readJson<Json>(automationsFile)
  const automations = storedAutomations ? masterAutomations(storedAutomations, !remoteHost) : null
  if (automations) await rewrite(automationsFile, automations.stored)
  if (masterId) {
    const linksFile = join(home, 'connector', 'conversations.json')
    const stored = await readJson<Json[]>(linksFile)
    const links = Array.isArray(stored) ? masterLinks(stored, masterId) : null
    if (links) await rewrite(linksFile, links)
  }
  const devicesFile = join(home, 'devices.json')
  const storedDevices = await readJson<Json>(devicesFile)
  const devices = storedDevices ? masterDevices(storedDevices) : null
  if (devices) await rewrite(devicesFile, devices)

  // Where there is no Master, the person hears what was turned off.
  if (remoteHost && (bots.length || automations?.turnedOff)) {
    const todosFile = join(home, 'todos.json')
    const todos = (await readJson<Json[]>(todosFile)) ?? []
    const off = automations?.turnedOff ? ` ${automations.turnedOff} of their automation(s) were turned off.` : ''
    const text = `The bots on this host are gone: the Master lives on your desktop computer.${off}`
    if (existsSync(todosFile)) await copyFile(todosFile, `${todosFile}.before-master`, constants.COPYFILE_EXCL).catch(() => undefined)
    await writeFile(todosFile, JSON.stringify([...(Array.isArray(todos) ? todos : []), { id: crypto.randomUUID(), text, done: false, createdAt: now }], null, 2))
  }

  const strip = ({ botId: _botId, ...rest }: Json) => rest
  const saved: SavedMaster = {
    master: null,
    ...(seed ? { seed } : {}),
    ...(homesToLeave.length ? { homesToLeave } : {}),
    accessRequests: seed ? ((old.accessRequests ?? []).map(strip) as unknown as SavedMaster['accessRequests']) : [],
    notices: seed ? ((old.notices ?? []).map(strip) as unknown as SavedMaster['notices']) : [],
    migratedFromBotsAt: now
  }
  await writeFile(masterPath(home), JSON.stringify(saved, null, 2))
  if (existsSync(`${botsFile}.migrated`)) await rm(botsFile, { force: true })
  else await rename(botsFile, `${botsFile}.migrated`)
  log(
    seed
      ? `master: ${bots.length} bot(s) became the Master "${seed.name}" (old files kept as *.before-master and bots.json.migrated)`
      : `master: ${bots.length} bot(s) removed; this host keeps no Master (old files kept as *.before-master and bots.json.migrated)`
  )
}
