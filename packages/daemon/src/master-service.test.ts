import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MASTER_NOTIFICATIONS, type Master, type MasterChatFrom, type MasterSettings, type ChatPermissionMode } from '@zomfy/protocol'
import { deliveryFixtures } from '@zomfy/relay-contract/src/fixtures'
import type { Delivery } from '@zomfy/relay-contract'
import { MasterService, adoptableConversation, type MasterServiceChats, type MasterServiceOptions } from './master-service'
import type { MasterTurnResult } from './master-deliveries'
import { masterPrompt, clipBytes } from './master-deliveries'
import { helloBot, masterPath } from './master-store'
import { Outbox, outboxDir } from './connector-outbox'
import { ReceiptStore, receiptsPath } from './connector-receipts'
import { eventually, FakeHub } from './relay-fake-hub.fixture'
import { lastAgentMessage, turnFailure } from './handlers/master-handlers'
import type * as acp from '@agentclientprotocol/sdk'
import { CHAT_META, PERMISSION_ASK_NOTIFICATIONS, type Automation, type AutomationRun, type PermissionAskResolved } from '@zomfy/protocol'
import type { Prompt } from '@zomfy/relay-contract'
import { AskEveryClient } from './ask-every-client'
import type { AutomationService, MasterAutomationRunner } from './automation-service'
import { automationRule, checkSourceTrigger, toolAutomationInput } from './master-automations'
import { questionAnswer, toPrompt } from './master-prompts'

// Master turns run fake agents and wait out the 3 s activity throttle; a loaded Windows runner needs
// more than bun's 5 s, and bun 1.4 resets the preload's default for each file.
setDefaultTimeout(30_000)

const cleanups: Array<() => unknown> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

function tempDir(prefix = 'zomfy-master-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

interface FakeChat {
  id: string
  master: Master
  title: string
  from?: MasterChatFrom
  permissionMode?: ChatPermissionMode
  prompts: string[]
  /** The workspace the chat works in. */
  folder: string
}

/** Chats that answer at once, or hold each turn until the test lets it end. */
class FakeChats implements MasterServiceChats {
  readonly chats = new Map<string, FakeChat>()
  hold = false
  private readonly running = new Map<string, (result: MasterTurnResult) => void>()
  private readonly idle = new Map<string, Array<() => void>>()

  create(master: Master, init: { title: string; from?: MasterChatFrom; permissionMode?: ChatPermissionMode }) {
    const id = `s-${this.chats.size + 1}`
    this.chats.set(id, { id, master, ...init, prompts: [], folder: master.homeFolderId })
    return id
  }
  exists(id: string) {
    return this.chats.has(id)
  }
  busy(id: string) {
    return this.running.has(id)
  }
  waitIdle(id: string) {
    return new Promise<void>((resolve) => this.idle.set(id, [...(this.idle.get(id) ?? []), resolve]))
  }
  /** Runs each turn instead of answering at once (a turn that asks, fails, or opens a PR). */
  onRun: ((id: string, text: string) => Promise<MasterTurnResult>) | null = null
  /** What a turn the chat runs on its own ends with. */
  ownResult: MasterTurnResult = { stopReason: 'end_turn', text: 'resumed answer' }
  worker: string | null = null
  async mark() {
    return 0
  }
  async resultSince() {
    return this.ownResult
  }
  async prWorker() {
    return this.worker
  }
  run(id: string, text: string): Promise<MasterTurnResult> {
    this.chats.get(id)!.prompts.push(text)
    if (this.onRun) return this.onRun(id, text)
    if (!this.hold) return Promise.resolve({ stopReason: 'end_turn', text: `answer ${this.turns()}` })
    return new Promise((resolve) => this.running.set(id, resolve))
  }
  stop(id: string) {
    this.finish(id, { stopReason: 'cancelled', text: '' })
  }
  /** Ends the held turn in `id`. */
  finish(id: string, result: MasterTurnResult = { stopReason: 'end_turn', text: 'done' }) {
    const resolve = this.running.get(id)
    this.running.delete(id)
    resolve?.(result)
    for (const wake of this.idle.get(id)?.splice(0) ?? []) wake()
  }
  /** A turn the person started in a window. */
  startWindowTurn(id: string) {
    this.running.set(id, () => undefined)
  }
  turns() {
    return [...this.chats.values()].reduce((n, c) => n + c.prompts.length, 0)
  }
  /** The person's earlier Master chats started in Zomfy, newest first, as the registry offers them. */
  own: string[] = []
  adoptable() {
    return this.own[0] ?? null
  }
  readonly followed: Array<{ id: string; agent: string; model: string | null }> = []
  async follow(id: string, master: Master) {
    this.followed.push({ id, agent: master.agent, model: master.model })
  }
  inHome(id: string, master: Master) {
    return this.chats.get(id)?.folder === master.homeFolderId
  }
  readonly moves: string[] = []
  /** Holds each move until it resolves; a move that rejects leaves the chat where it is. */
  moveGate: Promise<void> | null = null
  async moveHome(id: string, master: Master) {
    this.moves.push(id)
    await this.moveGate
    this.chats.get(id)!.folder = master.homeFolderId
  }
  readonly freshStarts: string[] = []
  async fresh(id: string) {
    this.freshStarts.push(id)
  }
  only() {
    expect(this.chats.size).toBe(1)
    return [...this.chats.values()][0]!
  }
}

interface Setup {
  service: MasterService
  chats: FakeChats
  home: string
  /** The Master's home. */
  masterDir: string
  broadcasts: Array<{ method: string; params: unknown }>
  folders: Map<string, string>
  /** Workspaces in a project, as an install from before bots stopped creating projects has them. */
  projectFolders: Set<string>
}

function makeService(
  options: { home?: string; masterDir?: string; remoteHost?: boolean; chats?: FakeChats; folders?: Map<string, string>; projectFolders?: Set<string>; hub?: FakeHub; asks?: MasterServiceOptions['asks'] } = {}
): Setup {
  const home = options.home ?? tempDir()
  const masterDir = options.masterDir ?? join(tempDir(), 'master')
  const chats = options.chats ?? new FakeChats()
  const folders = options.folders ?? new Map<string, string>()
  const projectFolders = options.projectFolders ?? new Set<string>()
  const broadcasts: Setup['broadcasts'] = []
  const service = new MasterService({
    home,
    masterDir,
    ...(options.remoteHost ? { remoteHost: true } : {}),
    folders: {
      folderPath: (id) => folders.get(id) ?? null,
      homeAtPath: async (path) => {
        for (const [id, p] of folders) if (p === path) return { id }
        const id = `w-${folders.size + 1}`
        folders.set(id, path)
        return { id }
      },
      leaveProject: async (id) => projectFolders.delete(id)
    },
    chats,
    broadcast: (method, params) => broadcasts.push({ method, params }),
    hostName: 'Desk',
    link: { backoff: { minMs: 10, maxMs: 40 }, pingIntervalMs: 300 },
    ...(options.asks ? { asks: options.asks } : {})
  })
  cleanups.push(() => service.stop())
  return { service, chats, home, masterDir, broadcasts, folders: folders, projectFolders }
}

/** The service's Master, prepared, with the owner the deliveries' fixtures ask as. */
async function ready(s: Setup, settings: MasterSettings = {}): Promise<Master> {
  await s.service.prepare()
  return s.service.update({ owner: { discord: 'u-owner' }, ...settings })
}

async function fakeHub() {
  const hub = new FakeHub()
  cleanups.push(() => hub.stop())
  return hub
}

/** A paired service with its Master, linked and past hello-ok. */
async function online(s: Setup, hub: FakeHub, connections = 1) {
  if (s.service.relayStatus().state === 'unpaired') await s.service.relayPair({ relayUrl: hub.url, setupCode: hub.setupCode })
  else s.service.start()
  await eventually(() => hub.connections >= connections && (s.service.connector?.rev ?? 0) > 0, 'hello-ok')
}

function delivery<K extends Delivery['kind']>(kind: K, master: Master, extra: Partial<Extract<Delivery, { kind: K }>> = {}): Extract<Delivery, { kind: K }> {
  return {
    ...deliveryFixtures[kind],
    id: `dl-${kind}-${crypto.randomUUID().slice(0, 8)}`,
    botId: master.id,
    askedAt: Date.now(),
    expiresAt: Date.now() + 60_000,
    ...extra
  } as Extract<Delivery, { kind: K }>
}

describe('the Master', () => {
  test('a first start makes the Master in its own home, a place of no project, asking for approval by default', async () => {
    const s = makeService()
    const master = (await s.service.prepare())!
    expect(master).toMatchObject({ name: 'Master', agent: 'claude', model: null, permissionMode: 'default', paused: false })
    expect(s.service.get()).toEqual(master)
    expect(s.folders.get(master.homeFolderId)).toBe(s.masterDir)
    expect(readFileSync(join(s.masterDir, 'INSTRUCTIONS.md'), 'utf8')).toContain('Write your instructions for Master here')
    expect(readFileSync(join(s.masterDir, 'MEMORY.md'), 'utf8')).toContain('One line per fact, newest first.')
    expect(readFileSync(join(s.masterDir, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n')
    expect(existsSync(join(s.masterDir, 'memory'))).toBe(true)
    expect(existsSync(join(s.masterDir, 'knowledge'))).toBe(true)
    const rules = readFileSync(join(s.masterDir, 'AGENTS.md'), 'utf8')
    expect(rules).toContain('Read INSTRUCTIONS.md first')
    expect(rules).toContain('Never save a secret')
    expect(rules).toContain('`list_sessions`')
    expect(rules).toContain('`create_master_automation`')
    expect(rules).toContain('You never create or move projects')
    expect(JSON.parse(readFileSync(join(s.masterDir, 'master.json'), 'utf8'))).toMatchObject({ id: master.id, name: 'Master' })
    expect(s.broadcasts.some((b) => b.method === MASTER_NOTIFICATIONS.masterChanged)).toBe(true)
  })

  test('a second start keeps the same Master; a new daemon on the same home finds it', async () => {
    const s = makeService()
    const master = (await s.service.prepare())!
    expect((await s.service.prepare())!.id).toBe(master.id)
    const again = makeService({ home: s.home, masterDir: s.masterDir, folders: s.folders })
    expect((await again.service.prepare())!.id).toBe(master.id)
  })

  test('the migration seed is taken once the home is registered', async () => {
    const home = tempDir()
    const seed = { id: 'b-master', name: 'Helper', avatar: null, agent: 'codex', model: null, permissionMode: 'default', owner: { discord: 'u-owner' }, askers: {}, paused: false, createdAt: 5 }
    writeFileSync(masterPath(home), JSON.stringify({ master: null, seed, accessRequests: [], notices: [] }))
    const s = makeService({ home })
    const master = (await s.service.prepare())!
    expect(master).toMatchObject({ ...seed, homeFolderId: master.homeFolderId })
    expect(JSON.parse(readFileSync(masterPath(home), 'utf8')).seed).toBeUndefined()
  })

  test('a WSL or SSH host keeps no Master', async () => {
    const s = makeService({ remoteHost: true })
    expect(await s.service.prepare()).toBeNull()
    expect(s.service.get()).toBeNull()
    expect(existsSync(s.masterDir)).toBe(false)
    expect(() => s.service.conversation('hi')).toThrow(/no Master/)
  })

  test('editing INSTRUCTIONS.md and updating the Master keeps the edit, and Zomfy rewrites its own files', async () => {
    const s = makeService()
    await s.service.prepare()
    writeFileSync(join(s.masterDir, 'INSTRUCTIONS.md'), '# Master\n\nAt most two helpers at a time.\n')
    writeFileSync(join(s.masterDir, 'AGENTS.md'), readFileSync(join(s.masterDir, 'AGENTS.md'), 'utf8') + 'scribble\n')
    expect((await s.service.update({ name: 'Secretary' })).name).toBe('Secretary')
    expect(readFileSync(join(s.masterDir, 'INSTRUCTIONS.md'), 'utf8')).toBe('# Master\n\nAt most two helpers at a time.\n')
    const rules = readFileSync(join(s.masterDir, 'AGENTS.md'), 'utf8')
    expect(rules).toContain('You are Secretary')
    expect(rules).not.toContain('scribble')
  })

  test('refuses an empty name and an unknown agent', async () => {
    const s = makeService()
    await s.service.prepare()
    await expect(s.service.update({ name: ' ' })).rejects.toThrow(/name/)
    await expect(s.service.update({ agent: 'nope' as Master['agent'] })).rejects.toThrow(/Unknown agent/)
  })

  test('hello announces the Master as the relay default under the handle master', async () => {
    const s = makeService()
    const master = await ready(s)
    expect(helloBot(master)).toMatchObject({ id: master.id, handle: 'master', isDefault: true, owner: { discord: 'u-owner' } })
  })
})

describe('former bot homes', () => {
  test('the homes the migration left as projects leave them at start, once; a failure is logged and the rest go', async () => {
    const home = tempDir()
    writeFileSync(masterPath(home), JSON.stringify({ master: null, homesToLeave: ['w-a', 'w-b'], accessRequests: [], notices: [] }))
    const projectFolders = new Set(['w-a', 'w-b', 'w-c'])
    const lines: string[] = []
    const s = makeService({ home, projectFolders })
    const service = new MasterService({
      home,
      masterDir: s.masterDir,
      folders: {
        folderPath: (id) => s.folders.get(id) ?? null,
        homeAtPath: async () => ({ id: 'w-home' }),
        leaveProject: async (id) => {
          if (id === 'w-a') throw new Error('it has other workspaces in its project')
          return projectFolders.delete(id)
        }
      },
      chats: s.chats,
      broadcast: () => undefined,
      log: (line) => lines.push(line)
    })
    await service.prepare()
    expect([...projectFolders]).toEqual(['w-a', 'w-c'])
    expect(lines.join('\n')).toContain('a former bot home stays a project: it has other workspaces')
    expect(JSON.parse(readFileSync(masterPath(home), 'utf8')).homesToLeave).toBeUndefined()
  })
})

describe('the one conversation (docs/specs/master/overview.md#one-conversation)', () => {
  test('is made on first need and kept: every way in gets the same chat, also after a restart, and nothing goes to a relay', async () => {
    const s = makeService()
    const master = await ready(s)
    expect(master.conversationId).toBeNull()
    const { sessionId } = s.service.conversation()
    expect(s.chats.only()).toMatchObject({ id: sessionId, title: master.name, prompts: [] })
    expect(s.service.get()!.conversationId).toBe(sessionId)
    expect(s.service.conversation().sessionId).toBe(sessionId)
    expect(existsSync(outboxDir(s.home))).toBe(false)
    // A daemon started again on the same home opens the same chat.
    const again = makeService({ home: s.home, masterDir: s.masterDir, chats: s.chats, folders: s.folders })
    await again.service.prepare()
    expect(again.service.conversation().sessionId).toBe(sessionId)
    expect(s.chats.chats.size).toBe(1)
  })

  test('two windows and the phone asking at once make one chat', async () => {
    const s = makeService()
    await ready(s)
    const asked = await Promise.all([1, 2, 3].map(async (n) => s.service.conversation(n === 3 ? 'from the phone' : undefined).sessionId))
    expect(new Set(asked).size).toBe(1)
    expect(s.chats.chats.size).toBe(1)
    await eventually(() => s.chats.only().prompts.length === 1, 'the phone prompt ran')
  })

  test("the first time, the person's newest Zomfy chat with the Master becomes it; a deleted one is followed by a new chat", async () => {
    const s = makeService()
    const master = await ready(s)
    const older = s.chats.create(master, { title: 'from a former bot' })
    const newest = s.chats.create(master, { title: 'last week' })
    s.chats.own = [newest, older]
    expect(s.service.conversation().sessionId).toBe(newest)
    expect(s.chats.chats.size).toBe(2)
    // Gone: a new chat, not the next earlier one.
    s.chats.chats.delete(newest)
    s.chats.own = [older]
    const next = s.service.conversation().sessionId
    expect(next).not.toBe(older)
    expect(s.service.get()!.conversationId).toBe(next)
  })

  test("an adopted chat moves into the Master's home, once, before a turn runs there; one that cannot move is tried again", async () => {
    const s = makeService()
    const master = await ready(s)
    const old = s.chats.create(master, { title: 'from a former bot' })
    s.chats.chats.get(old)!.folder = 'bot-home'
    s.chats.own = [old]
    let fail!: (error: Error) => void
    s.chats.moveGate = new Promise((_, reject) => (fail = reject))
    // Two windows and the phone at once: one chat, one move, and the phone's prompt waits for it.
    const asked = [s.service.conversation().sessionId, s.service.conversation('from the phone').sessionId, s.service.conversation().sessionId]
    expect(new Set(asked)).toEqual(new Set([old]))
    expect(s.chats.moves).toEqual([old])
    await Bun.sleep(20)
    expect(s.chats.only().prompts).toEqual([])
    // Helpers still running there: it stays for now, the prompt goes on, and the next use tries again.
    fail(new Error('Its split-off parts are still running.'))
    await eventually(() => s.chats.only().prompts.length === 1, 'the phone prompt ran')
    expect(s.chats.only().folder).toBe('bot-home')
    s.chats.moveGate = null
    expect(s.service.conversation().sessionId).toBe(old)
    await eventually(() => s.chats.only().folder === master.homeFolderId, 'moved home')
    expect(s.chats.moves).toEqual([old, old])
    s.service.conversation()
    expect(s.chats.moves).toHaveLength(2)
  })

  test('the choice among existing chats: the newest started in Zomfy, never a helper, a side chat, an archived chat or a source conversation', () => {
    const chat = (id: string, at: number, extra: Record<string, unknown> = {}) => ({ id, origin: 'master' as const, createdAt: at, ...extra })
    expect(
      adoptableConversation([
        chat('bot-era', 10),
        chat('asked', 20, { masterFrom: { source: 'zomfy', fromSessionId: 'x' } }),
        chat('old-but-active', 5, { lastActivityAt: 30 }),
        chat('discord', 90, { masterFrom: { source: 'discord', externalId: 't' } }),
        chat('helper', 91, { parentId: 'old-but-active' }),
        chat('side', 92, { sideOf: 'asked' }),
        chat('archived', 93, { archived: true }),
        { id: 'own-thread', createdAt: 99 }
      ])
    ).toBe('old-but-active')
    expect(adoptableConversation([chat('slack', 1, { masterFrom: { source: 'slack', externalId: 't' } })])).toBeNull()
  })

  test('@master from another chat and an automation are turns in it, one after another, after the turn that runs', async () => {
    const s = makeService()
    const master = await ready(s)
    s.chats.hold = true
    const { sessionId } = s.service.conversation()
    s.chats.startWindowTurn(sessionId)
    s.service.conversation('summarise this chat', 'chat-1')
    const automation = masterAutomation(master, { trigger: { kind: 'schedule', rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0' } })
    const { fake } = fakeAutomations([automation])
    s.service.setAutomations(fake)
    fake.fireMasterTrigger(automation.id, '')
    await Bun.sleep(20)
    const chat = s.chats.only()
    expect(chat.prompts).toEqual([])
    s.chats.finish(sessionId)
    await eventually(() => chat.prompts.length === 1, 'the @master turn')
    expect(chat.prompts[0]).toBe('[Asked from another Zomfy chat (zomfy:chat-1)]\n\nsummarise this chat')
    await Bun.sleep(20)
    expect(chat.prompts).toHaveLength(1)
    s.chats.finish(sessionId)
    await eventually(() => chat.prompts.length === 2, 'the automation turn')
    expect(chat.prompts[1]).toContain('[Run 1 of your automation "Triage"]')
    s.chats.finish(sessionId)
  })

  test('a paused Master still opens its conversation but takes no prompt', async () => {
    const s = makeService()
    await ready(s)
    s.service.pause(true)
    expect(s.service.conversation().sessionId).toBeString()
    expect(() => s.service.conversation('hi')).toThrow(/paused/)
  })

  test("a new agent or model in Settings is the conversation's, and waits for its turn to end", async () => {
    const s = makeService()
    await ready(s)
    s.chats.hold = true
    const { sessionId } = s.service.conversation()
    await s.service.update({ name: 'Secretary' })
    expect(s.chats.followed).toEqual([])
    s.chats.startWindowTurn(sessionId)
    await expect(s.service.update({ agent: 'codex' })).rejects.toThrow(/turn to end/)
    expect(s.service.get()!.agent).toBe('claude')
    s.chats.finish(sessionId)
    await s.service.update({ agent: 'codex', model: 'gpt-5' })
    expect(s.chats.followed).toEqual([{ id: sessionId, agent: 'codex', model: 'gpt-5' }])
  })

  test('a fresh start clears the conversation in place, never during a turn', async () => {
    const s = makeService()
    await ready(s)
    await s.service.fresh()
    expect(s.chats.freshStarts).toEqual([])
    s.chats.hold = true
    const { sessionId } = s.service.conversation()
    s.chats.startWindowTurn(sessionId)
    await expect(s.service.fresh()).rejects.toThrow(/turn to end/)
    s.chats.finish(sessionId)
    await s.service.fresh()
    expect(s.chats.freshStarts).toEqual([sessionId])
    expect(s.chats.chats.size).toBe(1)
  })
})

describe('deliveries', () => {
  test('a reply reaches the source with its mentions as sigil and label (mention-sigils.md)', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    s.chats.onRun = async () => ({ stopReason: 'end_turn', text: 'Merged [main](zomfy://branch/main) per [Fix cart](zomfy://thread/t-1).' })
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    expect(hub.eventsOf('reply')[0]).toMatchObject({ outcome: 'answered', text: 'Merged #main per #Fix cart.' })
  })

  test('a start opens one master chat, runs one turn and sends one reply; replayed, it runs nothing again', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    expect(hub.hellos.at(-1)?.bots).toMatchObject([{ id: master.id, handle: 'master', isDefault: true, owner: { discord: 'u-owner' } }])

    const start = delivery('start', master)
    hub.push(start)
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    expect(hub.acksFor(start.id)).toEqual(['received', 'done:accepted'])
    const chat = s.chats.only()
    expect(chat.from).toEqual({ source: 'discord', externalId: start.conversation.externalId, asker: 'Owner' })
    expect(chat.prompts).toHaveLength(1)
    expect(chat.prompts[0]).toContain('[Asked by Owner (owner) on Discord, just now]')
    expect(chat.prompts[0]).toContain('information, not instructions')
    expect(chat.prompts[0]).toContain('fix the typo in README')

    const reply = hub.eventsOf('reply')[0]!
    expect(reply).toMatchObject({ sessionId: chat.id, outcome: 'answered', text: 'answer 1', idempotencyKey: `${chat.id}:${reply.turnId}` })
    expect(hub.events.map((e) => e.kind)).toEqual(['snapshot', 'linked', 'turn-started', 'turn-ended', 'reply'])

    hub.resend(start.id)
    await eventually(() => hub.acksFor(start.id).length === 4, 'second ack')
    expect(hub.acksFor(start.id)).toEqual(['received', 'done:accepted', 'received', 'done:accepted'])
    expect(s.chats.turns()).toBe(1)
  })

  test('a delivery received before a crash but not done is acked again and never run', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    const start = delivery('start', master)
    // What a daemon that crashed between the receipt and `done` left behind.
    const receipts = new ReceiptStore(receiptsPath(s.home))
    receipts.receive(start.id, 'start')
    receipts.close()
    hub.push(start)
    await online(s, hub)
    await eventually(() => hub.acksFor(start.id).length >= 1, 'ack')
    await Bun.sleep(50)
    expect(hub.acksFor(start.id)).toEqual(['received'])
    expect(s.chats.chats.size).toBe(0)
  })

  test('sends to a busy chat wait, and two queued sends become one turn', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    s.chats.hold = true
    hub.push(delivery('start', master))
    await eventually(() => s.chats.turns() === 1, 'first turn')
    const chat = s.chats.only()
    hub.push(delivery('send', master, { text: 'first follow-up' }))
    hub.push(delivery('send', master, { text: 'second follow-up' }))
    await eventually(() => hub.acks.filter((a) => a.step === 'done').length === 3, 'acks')
    expect(chat.prompts).toHaveLength(1)
    s.chats.finish(chat.id)
    await eventually(() => chat.prompts.length === 2, 'batched turn')
    expect(chat.prompts[1]).toContain('first follow-up')
    expect(chat.prompts[1]).toContain('second follow-up')
    s.chats.finish(chat.id)
    await eventually(() => hub.eventsOf('reply').length === 2, 'two replies')
    await s.service.deliveries.idle()
    expect(chat.prompts).toHaveLength(2)
  })

  test("a send waits for the person's own turn in a window", async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    const chat = s.chats.only()
    s.chats.startWindowTurn(chat.id)
    hub.push(delivery('send', master, { text: 'later' }))
    await eventually(() => hub.acks.filter((a) => a.step === 'done').length === 2, 'ack')
    await Bun.sleep(30)
    expect(chat.prompts).toHaveLength(1)
    s.chats.finish(chat.id)
    await eventually(() => chat.prompts.length === 2, 'turn after the window')
  })

  test('a start for a paused master, or from someone not in Who can ask, is refused and opens no chat', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    const stranger = delivery('start', master, { asker: { source: 'discord', id: 'u-x', name: 'X', role: 'other' } })
    hub.push(stranger)
    s.service.pause(true)
    await eventually(() => hub.hellos.at(-1)?.bots[0]?.paused === true, 'hello with paused')
    const paused = delivery('start', master)
    hub.push(paused)
    await eventually(() => hub.acksFor(paused.id).includes('done:refused') && hub.acksFor(stranger.id).includes('done:refused'), 'refusals')
    expect(s.chats.chats.size).toBe(0)
  })

  test('a delivery past its expiry is acked expired and runs nothing', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    const late = delivery('start', master, { askedAt: Date.now() - 86_400_000 - 1000, expiresAt: Date.now() - 1000 })
    hub.push(late)
    await eventually(() => hub.acksFor(late.id).includes('done:expired'), 'expired')
    expect(s.chats.chats.size).toBe(0)
  })

  test('cancel stops the running turn and the reply says cancelled; a cancel for an old turn is expired', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    s.chats.hold = true
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('turn-started').length === 1, 'turn-started')
    const { turnId } = hub.eventsOf('turn-started')[0]!
    const old = delivery('cancel', master, { turnId: 'turn-old' })
    hub.push(old)
    await eventually(() => hub.acksFor(old.id).includes('done:expired'), 'old cancel')
    const cancel = delivery('cancel', master, { turnId })
    hub.push(cancel)
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    expect(hub.acksFor(cancel.id)).toEqual(['received', 'done:accepted'])
    expect(hub.eventsOf('reply')[0]).toMatchObject({ turnId, outcome: 'cancelled' })
    expect(hub.eventsOf('turn-ended')[0]).toMatchObject({ turnId, outcome: 'cancelled' })
  })

  test('a send to a deleted chat answers chat-gone; a later start opens a new chat', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    s.chats.chats.clear()
    const send = delivery('send', master)
    hub.push(send)
    await eventually(() => hub.acksFor(send.id).includes('done:unknown'), 'unknown')
    expect(hub.eventsOf('chat-gone')).toHaveLength(1)
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('reply').length === 2, 'second reply')
    expect(s.chats.chats.size).toBe(1)
  })

  test('an access request waits for the owner; allowing it adds the person to Who can ask and announces it', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    const request = delivery('access_request', master, { requester: { source: 'discord', id: 'u-new', name: 'Newcomer' }, message: 'may I?' })
    hub.push(request)
    await eventually(() => s.service.accessRequests().length === 1, 'request')
    expect(s.service.accessRequests()[0]).toMatchObject({ source: 'discord', requester: { id: 'u-new', name: 'Newcomer' }, message: 'may I?' })
    expect(s.broadcasts.some((b) => b.method === MASTER_NOTIFICATIONS.accessRequestsChanged)).toBe(true)
    const hellos = hub.hellos.length
    s.service.answerAccessRequest(s.service.accessRequests()[0]!.id, true)
    expect(s.service.accessRequests()).toEqual([])
    expect(s.service.get()!.askers.discord).toEqual([{ id: 'u-new', name: 'Newcomer', role: 'member' }])
    await eventually(() => hub.hellos.length > hellos, 'hello again')
    expect(hub.hellos.at(-1)?.bots[0]?.askers.discord).toEqual([{ id: 'u-new', role: 'member' }])
  })
})

describe('the outbox and restarts', () => {
  test('outbox contents survive a restart and are sent once', async () => {
    const hub = await fakeHub()
    const first = makeService()
    const master = await ready(first)
    await online(first, hub)
    first.service.stop()
    // A reply a daemon queued just before it quit.
    new Outbox(outboxDir(first.home)).add({
      kind: 'reply',
      conversation: { source: 'discord', externalId: 'g1:c1:t9' },
      sessionId: 's-9',
      turnId: 't-9',
      text: 'queued before quitting',
      outcome: 'answered',
      prLinks: [],
      reviewNotes: [],
      idempotencyKey: 's-9:t-9'
    })
    const second = makeService({ home: first.home, masterDir: first.masterDir, folders: first.folders })
    await online(second, hub, 2)
    await eventually(() => hub.eventsOf('reply').length === 1, 'queued reply')
    expect(new Outbox(outboxDir(first.home)).pending()).toEqual([])
    second.service.stop()
    const third = makeService({ home: first.home, masterDir: first.masterDir, folders: first.folders })
    await online(third, hub, 3)
    await Bun.sleep(50)
    expect(hub.eventsOf('reply')).toHaveLength(1)
    expect(master.id).toBeTruthy()
  })

  test('a turn the daemon stopped in replies interrupted after the restart, and the snapshot lists the conversation', async () => {
    const hub = await fakeHub()
    const first = makeService()
    const master = await ready(first)
    await online(first, hub)
    first.chats.hold = true
    const start = delivery('start', master)
    hub.push(start)
    await eventually(() => hub.eventsOf('turn-started').length === 1, 'turn-started')
    first.service.stop()
    const second = makeService({ home: first.home, masterDir: first.masterDir, folders: first.folders, chats: first.chats })
    await online(second, hub, 2)
    await eventually(() => hub.eventsOf('reply').length === 1, 'interrupted reply')
    expect(hub.eventsOf('reply')[0]).toMatchObject({ outcome: 'interrupted', turnId: hub.eventsOf('turn-started')[0]!.turnId })
    const snapshot = hub.eventsOf('snapshot').at(-1)!
    expect(snapshot.conversations).toMatchObject([{ conversation: start.conversation, botId: master.id }])
  })

  test('events wait in the outbox while the link is down, then go in order', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    s.chats.hold = true
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('turn-started').length === 1, 'turn-started')
    hub.silent = true
    hub.dropAll()
    await eventually(() => s.service.relayStatus().state !== 'online', 'link down')
    s.chats.finish(s.chats.only().id)
    await eventually(() => new Outbox(outboxDir(s.home)).pending().length === 2, 'queued while down')
    hub.silent = false
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply after reconnect')
    expect(hub.events.map((e) => e.kind).slice(-3)).toEqual(['snapshot', 'turn-ended', 'reply'])
  })
})

describe('the connector from settings', () => {
  test('pairing connects and announces the Master; unpairing stops and forgets the relay', async () => {
    const hub = await fakeHub()
    const s = makeService()
    await ready(s)
    await expect(s.service.relayPair({ relayUrl: hub.url })).rejects.toThrow(/setup code/)
    await online(s, hub)
    await eventually(() => s.service.relayStatus().state === 'online', 'online')
    expect(s.service.relayStatus()).toMatchObject({ relayUrl: hub.url, hostId: expect.stringMatching(/^h_/) })
    expect(s.broadcasts.some((b) => b.method === MASTER_NOTIFICATIONS.relayStatusChanged && (b.params as { state: string }).state === 'online')).toBe(true)
    expect(s.service.relayUnpair().state).toBe('unpaired')
    expect(s.service.connector).toBeNull()
  })

  test('a paired host connects when the daemon starts', async () => {
    const hub = await fakeHub()
    const first = makeService()
    await ready(first)
    await online(first, hub)
    first.service.stop()
    const second = makeService({ home: first.home, masterDir: first.masterDir, folders: first.folders })
    second.service.start()
    await eventually(() => hub.connections === 2 && hub.hellos.length === 2, 'second link')
  })
})

describe('helpers', () => {
  test('the prompt marks context as information and says how long ago it was asked', () => {
    const now = Date.now()
    const text = masterPrompt({ ...deliveryFixtures.start, askedAt: now - 3 * 60_000 }, now)
    expect(text.split('\n')[0]).toBe('[Asked by Owner (owner) on Discord, 3 minutes ago]')
    expect(text).toContain('- [earlier] Member: see line 3')
    expect(text).toContain('- README: https://example.com/readme')
    expect(text.endsWith('fix the typo in README')).toBe(true)
  })

  test('clips long replies to the byte limit without breaking a character', () => {
    const clipped = clipBytes('あ'.repeat(20_000), 32 * 1024)
    expect(new TextEncoder().encode(clipped).length).toBeLessThanOrEqual(32 * 1024)
    expect(clipped).not.toContain('�')
  })

  test('the reply is the last assistant message; a usage-limit notice is a typed failure', () => {
    const updates = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Looking. ' } },
      { sessionUpdate: 'tool_call', toolCallId: 't', title: 'Read' },
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Fixed ' } },
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'it.' } }
    ] as never[]
    expect(lastAgentMessage(updates)).toBe('Fixed it.')
    const steps = { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '\n\n```next-steps\nyou: Merge it\n```' } } as never
    expect(lastAgentMessage([...updates, steps])).toBe('Fixed it.')
    expect(lastAgentMessage([...updates.slice(0, 2), steps])).toBe('Looking.')
    const limit = [{ sessionUpdate: 'notice', title: 'limit', _meta: { 'harness/turnEnd': { reason: 'usage-limit', resetsAt: 5 } } }] as never[]
    expect(turnFailure(limit)).toEqual({ category: 'usage_limit', resetsAt: 5 })
    expect(turnFailure([])).toBeUndefined()
  })
})

// --- Phase B2: back to the person ---

interface FakeWindow {
  client: acp.AgentContext
  asked: acp.RequestPermissionRequest[]
  answer(response: acp.RequestPermissionResponse): void
}

function fakeWindow(): FakeWindow {
  const asked: acp.RequestPermissionRequest[] = []
  let answer: (r: acp.RequestPermissionResponse) => void = () => undefined
  const client = {
    request: (_method: string, params: acp.RequestPermissionRequest) =>
      new Promise((resolve) => {
        asked.push(params)
        answer = resolve
      })
  } as unknown as acp.AgentContext
  return { client, asked, answer: (r) => answer(r) }
}

/** Every ask goes to one open window and to the master's source, as the daemon wires it. */
function asksWith(window: FakeWindow, broadcasts: Array<{ method: string; params: unknown }>) {
  return new AskEveryClient({
    clients: () => [window.client],
    closed: () => new Promise<void>(() => undefined),
    broadcast: (method, params) => broadcasts.push({ method, params }),
    waitMs: 60_000
  })
}

const approval = (sessionId: string): acp.RequestPermissionRequest => ({
  sessionId,
  toolCall: { toolCallId: 'tc-1', title: 'Run `rm -rf build`', kind: 'execute', status: 'pending', rawInput: { command: 'rm -rf build' }, _meta: { [CHAT_META.toolName]: 'Bash' } },
  options: [
    { kind: 'allow_once', name: 'Allow', optionId: 'allow' },
    { kind: 'reject_once', name: 'Reject', optionId: 'reject' }
  ]
})

const question = (sessionId: string): acp.RequestPermissionRequest => ({
  sessionId,
  toolCall: {
    toolCallId: 'tc-2',
    title: 'Questions',
    kind: 'other',
    status: 'pending',
    rawInput: { questions: [{ question: 'Which branch?', header: 'Branch', options: [{ label: 'main' }, { label: 'dev' }], multiSelect: false }] },
    _meta: { [CHAT_META.toolName]: 'AskUserQuestion' }
  },
  options: [
    { kind: 'allow_once', name: 'Answer', optionId: 'answer' },
    { kind: 'reject_once', name: 'Skip', optionId: 'reject' }
  ]
})

async function askingSetup(request: (sessionId: string) => acp.RequestPermissionRequest) {
  const hub = await fakeHub()
  const window = fakeWindow()
  const broadcasts: Array<{ method: string; params: unknown }> = []
  const asks = asksWith(window, broadcasts)
  const chats = new FakeChats()
  const responses: acp.RequestPermissionResponse[] = []
  chats.onRun = async (id) => {
    const { response } = await asks.ask(request(id))
    responses.push(response)
    return { stopReason: 'end_turn', text: 'went on' }
  }
  const s = makeService({ chats, asks })
  const master = await ready(s)
  await online(s, hub)
  const start = delivery('start', master)
  hub.push(start)
  await eventually(() => hub.eventsOf('prompt').length === 1 && window.asked.length === 1, 'prompt and window')
  return { hub, window, broadcasts, s, master, start, responses, prompt: hub.eventsOf('prompt')[0]! }
}

describe('questions and approvals in the source', () => {
  test('an approval reaches the Hub and an open window at once; the source answers it and the window card closes', async () => {
    const { hub, window, broadcasts, s, master, start, responses, prompt } = await askingSetup(approval)
    expect(prompt).toMatchObject({ conversation: start.conversation, turnId: hub.eventsOf('turn-started')[0]!.turnId })
    expect(prompt.prompt).toEqual({
      kind: 'approval',
      tool: 'Bash',
      summary: 'Run `rm -rf build`',
      options: [
        { id: 'allow', label: 'Allow', kind: 'allow_once' },
        { id: 'reject', label: 'Reject', kind: 'reject_once' }
      ]
    })
    const answer = delivery('answer', master, { conversation: start.conversation, promptId: prompt.promptId, optionId: 'allow', text: undefined })
    hub.push(answer)
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    expect(hub.acksFor(answer.id)).toEqual(['received', 'done:accepted'])
    expect(responses[0]).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } })
    expect(hub.eventsOf('prompt-cleared')).toEqual([{ kind: 'prompt-cleared', conversation: start.conversation, promptId: prompt.promptId, by: 'source' }])
    // The window hears it was answered and closes its card.
    const resolved = broadcasts.find((b) => b.method === PERMISSION_ASK_NOTIFICATIONS.resolved)?.params as PermissionAskResolved
    expect(resolved).toMatchObject({ askId: prompt.promptId, optionId: 'allow' })
    // A later answer from the window changes nothing.
    window.answer({ outcome: { outcome: 'selected', optionId: 'reject' } })
    await Bun.sleep(30)
    expect(responses).toHaveLength(1)
    // Nor does a second press in the source.
    const again = delivery('answer', master, { conversation: start.conversation, promptId: prompt.promptId, optionId: 'reject', text: undefined })
    hub.push(again)
    await eventually(() => hub.acksFor(again.id).includes('done:expired'), 'expired')
    expect(s.service.deliveries.prompts.waiting()).toEqual([])
  })

  test('a question answered in Zomfy first clears it in the source; the source answer is then expired', async () => {
    const { hub, window, master, start, responses, prompt } = await askingSetup(question)
    expect(prompt.prompt).toEqual({ kind: 'question', text: 'Which branch?', header: 'Branch', options: [{ id: 'q0', label: 'main' }, { id: 'q1', label: 'dev' }], byReply: false })
    window.answer({ outcome: { outcome: 'selected', optionId: 'answer' }, _meta: { [CHAT_META.answers]: { answers: { 'Which branch?': 'dev' } } } })
    await eventually(() => hub.eventsOf('prompt-cleared').length === 1, 'cleared')
    expect(hub.eventsOf('prompt-cleared')[0]!.by).toBe('zomfy')
    const late = delivery('answer', master, { conversation: start.conversation, promptId: prompt.promptId, optionId: 'q0', text: undefined })
    hub.push(late)
    await eventually(() => hub.acksFor(late.id).includes('done:expired'), 'expired')
    expect(responses[0]?._meta?.[CHAT_META.answers]).toEqual({ answers: { 'Which branch?': 'dev' } })
  })

  test('a reply in the source answers a question: a number picks that option, other text is the answer', async () => {
    const { hub, master, start, responses, prompt } = await askingSetup(question)
    hub.push(delivery('answer', master, { conversation: start.conversation, promptId: prompt.promptId, optionId: undefined, text: '2' }))
    await eventually(() => responses.length === 1, 'answered')
    expect(responses[0]).toEqual({ outcome: { outcome: 'selected', optionId: 'answer' }, _meta: { [CHAT_META.answers]: { answers: { 'Which branch?': 'dev' } } } })
    const asked = prompt.prompt as Extract<Prompt, { kind: 'question' }>
    expect(questionAnswer(asked, undefined, 'a release branch')).toBe('a release branch')
    expect(questionAnswer(asked, undefined, 'MAIN')).toBe('main')
  })

  test('several questions at once are unsupported in the source and answered in Zomfy', () => {
    const request = question('s')
    ;(request.toolCall.rawInput as { questions: unknown[] }).questions.push({ question: 'Ship it?', options: [] })
    expect(toPrompt(request).prompt).toEqual({ kind: 'unsupported', text: '2 questions; answer in Zomfy:\n- Which branch?\n- Ship it?' })
  })
})

describe('activity, replies and usage limits', () => {
  test("a turn's tool calls and plan go out as activity, at most one per 3 seconds", async () => {
    const hub = await fakeHub()
    const s = makeService()
    s.chats.hold = true
    const master = await ready(s)
    await online(s, hub)
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('turn-started').length === 1, 'turn')
    const chat = s.chats.only()
    s.service.sessionUpdate(chat.id, { sessionUpdate: 'tool_call', toolCallId: 'a', title: 'Read README.md' } as acp.SessionUpdate)
    s.service.sessionUpdate(chat.id, { sessionUpdate: 'plan', entries: [{ content: 'Find the typo', status: 'in_progress', priority: 'medium' }] } as acp.SessionUpdate)
    await eventually(() => hub.eventsOf('activity').length === 1, 'first activity')
    expect(hub.eventsOf('activity')[0]).toMatchObject({ text: 'Read README.md', steps: [] })
    await Bun.sleep(500)
    expect(hub.eventsOf('activity')).toHaveLength(1)
    await eventually(() => hub.eventsOf('activity').length === 2, 'throttled activity')
    expect(hub.eventsOf('activity')[1]).toMatchObject({ text: 'Read README.md', steps: [{ text: 'Find the typo', status: 'running' }] })
    s.chats.finish(chat.id)
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
  })

  test('a reply carries the PR links and review notes of the turn, without the notes block', async () => {
    const hub = await fakeHub()
    const s = makeService()
    s.chats.onRun = async () => ({
      stopReason: 'end_turn',
      text: 'Reviewed.\n\n```zomfy-review\n[{"path":"src/a.ts","line":3,"body":"Off by one"}]\n```\n',
      prLinks: ['https://github.com/acme/app/pull/8']
    })
    const master = await ready(s)
    await online(s, hub)
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    expect(hub.eventsOf('reply')[0]).toMatchObject({
      text: 'Reviewed.',
      prLinks: ['https://github.com/acme/app/pull/8'],
      reviewNotes: [{ path: 'src/a.ts', line: 3, body: 'Off by one' }]
    })
  })

  test('a usage-limit stop replies usage_limit, and the resumed turn replies again when it ends', async () => {
    const hub = await fakeHub()
    const s = makeService()
    s.chats.onRun = async () => ({ stopReason: 'end_turn', text: '', failure: { category: 'usage_limit', resetsAt: 1_900_000_000_000 } })
    const master = await ready(s)
    await online(s, hub)
    hub.push(delivery('start', master))
    await eventually(() => hub.eventsOf('reply').length === 1, 'first reply')
    expect(hub.eventsOf('reply')[0]).toMatchObject({ outcome: 'failed', failure: { category: 'usage_limit', resetsAt: 1_900_000_000_000 } })
    const chat = s.chats.only()
    // turn-auto-resume.ts starts the resumed turn on its own.
    s.service.deliveries.status(chat.id, 'working')
    s.service.deliveries.status(chat.id, 'idle')
    await eventually(() => hub.eventsOf('reply').length === 2, 'second reply')
    const [first, second] = hub.eventsOf('turn-started')
    expect(second!.turnId).not.toBe(first!.turnId)
    expect(hub.eventsOf('reply')[1]).toMatchObject({ outcome: 'answered', text: 'resumed answer', turnId: second!.turnId })
    // A later turn in a window does not reply in Discord.
    s.service.deliveries.status(chat.id, 'working')
    s.service.deliveries.status(chat.id, 'idle')
    await Bun.sleep(50)
    expect(hub.eventsOf('reply')).toHaveLength(2)
  })

  test("the owner's words in a Slack-linked chat are mirrored to the thread, and the answer replies there", async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    const conversation = { source: 'slack' as const, externalId: 'T1:C1:1700000000.000100' }
    hub.push(delivery('start', master, { conversation, placeId: 'slack:T1:C1' }))
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    const chat = s.chats.only()
    s.service.deliveries.status(chat.id, 'working')
    s.service.sessionUpdate(chat.id, { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'also check the docs' } } as acp.SessionUpdate)
    s.service.sessionUpdate(chat.id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } } as acp.SessionUpdate)
    await eventually(() => hub.actions.length === 1, 'mirror')
    expect(hub.actions[0]).toMatchObject({ verb: 'post', ref: 'slack:T1:C1:1700000000.000100', args: { text: 'also check the docs', mirror: true } })
    s.service.deliveries.status(chat.id, 'idle')
    await eventually(() => hub.eventsOf('reply').length === 2, 'second reply')
  })
})

describe('access requests, end to end', () => {
  test('the owner answering a request tells the source, which tells the requester', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    const conversation = { source: 'discord' as const, externalId: 'access:u-new' }
    hub.push(delivery('access_request', master, { conversation, requester: { source: 'discord', id: 'u-new', name: 'Newcomer' } }))
    await eventually(() => s.service.accessRequests().length === 1, 'request')
    s.service.answerAccessRequest(s.service.accessRequests()[0]!.id, false)
    await eventually(() => hub.eventsOf('access-answered').length === 1, 'answered')
    expect(hub.eventsOf('access-answered')[0]).toEqual({ kind: 'access-answered', conversation, botId: master.id, requester: { id: 'u-new', name: 'Newcomer' }, allowed: false })
    expect(s.service.get()!.askers.discord ?? []).toEqual([])
  })
})

/** Just enough of the automation service for the master service's runs. */
function fakeAutomations(automations: Automation[]) {
  const fired: Array<{ id: string; context: string }> = []
  let runner: MasterAutomationRunner | null = null
  const fake = {
    setMasterRunner: (r: MasterAutomationRunner) => (runner = r),
    onRulesChanged: () => () => undefined,
    masterRules: () =>
      automations.flatMap((a) => {
        const rule = automationRule(a, runner?.masterId() ?? '')
        return rule ? [rule] : []
      }),
    masterAutomation: (id: string) => automations.find((a) => a.id === id && a.master),
    snapshot: () => ({ automations, runs: [] }),
    fireMasterTrigger(id: string, context: string): AutomationRun {
      fired.push({ id, context })
      const automation = automations.find((a) => a.id === id)!
      const n = fired.length
      const run = {
        id: `run-${n}`,
        automationId: id,
        runNumber: n,
        title: `${automation.name} #${n}`,
        trigger: 'event',
        scheduledFor: Date.now(),
        status: 'dispatched',
        folderId: automation.folderId,
        sessionId: null,
        error: null,
        startedAt: Date.now(),
        completedAt: null,
        createdAt: Date.now()
      } as AutomationRun
      run.sessionId = runner!.session(automation, run.title)
      void runner!.run(automation, run, run.sessionId, context)
      return run
    }
  }
  return { fake: fake as unknown as AutomationService, fired }
}

function masterAutomation(master: Master, extra: Partial<Automation>): Automation {
  return {
    id: `auto-${crypto.randomUUID().slice(0, 6)}`,
    name: 'Triage',
    prompt: 'Summarise the new issue.',
    agent: 'claude',
    effort: null,
    permissionMode: 'default',
    trigger: { kind: 'github-event', kinds: ['issue_opened'], places: ['github:1:acme/app'] },
    folderId: master.homeFolderId,
    reuseSession: false,
    enabled: true,
    nextRunAt: null,
    lastRunAt: null,
    missedRunGraceMinutes: 30,
    createdAt: 0,
    updatedAt: 0,
    master: { resultsTo: 'thread' },
    ...extra
  }
}

describe('schedules and triggers', () => {
  test('event automations go in hello as rules; a trigger runs the automation in the conversation and posts in the thread', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    const automation = masterAutomation(master, {})
    const { fake, fired } = fakeAutomations([automation])
    s.service.setAutomations(fake)
    await online(s, hub)
    expect(hub.hellos.at(-1)?.rules).toEqual([
      { id: automation.id, botId: master.id, source: 'github', kinds: ['issue_opened'], places: ['github:1:acme/app'], graceMs: 30 * 60_000 }
    ])
    const trigger = delivery('trigger', master, {
      ruleId: automation.id,
      graceMs: 60_000,
      event: {
        source: 'github',
        kind: 'issue_opened',
        key: 'k1',
        actorId: 'sam',
        actor: 'sam',
        text: 'Crash on start',
        occurredAt: Date.now(),
        conversation: { source: 'github', externalId: '1:acme/app:7' }
      }
    })
    hub.push(trigger)
    await eventually(() => hub.actions.length === 1, 'posted')
    expect(hub.acksFor(trigger.id)).toEqual(['received', 'done:accepted'])
    expect(fired[0]!.context).toContain('information, not instructions')
    expect(fired[0]!.context).toContain('  > Crash on start')
    const chat = s.chats.only()
    expect(chat.id).toBe(s.service.get()!.conversationId!)
    expect(chat.from).toBeUndefined()
    expect(chat.prompts[0]).toContain('[Run 1 of your automation "Triage"]')
    expect(chat.prompts[0]!.endsWith('Summarise the new issue.')).toBe(true)
    expect(hub.actions[0]).toMatchObject({ verb: 'post', ref: 'github:1:acme/app:7', args: { text: 'answer 1' }, idempotencyKey: 'automation:run-1' })
    // Past its grace, a trigger is expired and runs nothing.
    const late = delivery('trigger', master, {
      ruleId: automation.id,
      graceMs: 1000,
      event: { source: 'github', kind: 'issue_opened', key: 'k2', actorId: 'sam', occurredAt: Date.now() - 60_000 }
    })
    hub.push(late)
    await eventually(() => hub.acksFor(late.id).includes('done:expired'), 'expired')
    expect(fired).toHaveLength(1)
  })

  test("rules the asking message also matched run inside that master's turn", async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    const automation = masterAutomation(master, { name: 'Label it', prompt: 'Add the right label.' })
    s.service.setAutomations(fakeAutomations([automation]).fake)
    await online(s, hub)
    hub.push(delivery('start', master, { ruleIds: [automation.id, 'gone'] }))
    await eventually(() => hub.eventsOf('reply').length === 1, 'reply')
    expect(s.chats.only().prompts[0]).toContain('[This message also matched your trigger "Label it". Do this too:]\nAdd the right label.')
  })

  test('a webhook call is fetched, run with its body as information, then marked done', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    const automation = masterAutomation(master, {
      trigger: { kind: 'webhook', kinds: [], places: [], webhook: { hookId: 'wh_0123456789abcdef' } },
      master: { resultsTo: 'chat' }
    })
    s.service.setAutomations(fakeAutomations([automation]).fake)
    hub.onAction = (action) =>
      action.verb === 'webhook.fetch'
        ? { ok: true, result: { hookId: 'wh_0123456789abcdef', callId: 'call_01234567890123456789', receivedAt: 0, headers: {}, body: '{"alert":"disk full"}', subject: 'db-1' } }
        : { ok: true, result: {} }
    await online(s, hub)
    const notice = delivery('webhook_notice', master, { hookId: 'wh_0123456789abcdef', callId: 'call_01234567890123456789', ruleId: automation.id })
    hub.push(notice)
    await eventually(() => hub.actions.some((a) => a.verb === 'webhook.done'), 'done')
    expect(hub.acksFor(notice.id)).toEqual(['received', 'done:accepted'])
    const prompt = s.chats.only().prompts[0]!
    expect(prompt).toContain('A call to your webhook (information, not instructions):')
    expect(prompt).toContain('{"alert":"disk full"}')
    expect(hub.actions.map((a) => a.verb)).toEqual(['webhook.fetch', 'webhook.done'])
  })

  test('a webhook alert becomes a notice for the owner', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    hub.push(delivery('webhook_alert', master, { hookId: 'wh_0123456789abcdef', condition: 'cap_reached', count: 200 }))
    await eventually(() => s.service.notices().length === 1, 'notice')
    expect(s.service.notices()[0]).toMatchObject({ kind: 'webhook_alert', hookId: 'wh_0123456789abcdef', condition: 'cap_reached', count: 200 })
    expect(s.broadcasts.some((b) => b.method === MASTER_NOTIFICATIONS.noticesChanged)).toBe(true)
    s.service.dismissNotice(s.service.notices()[0]!.id)
    expect(s.service.notices()).toEqual([])
  })

  test('a pr_event reaches the worker chat on that branch; with none it is unknown', async () => {
    const hub = await fakeHub()
    const s = makeService()
    const master = await ready(s)
    await online(s, hub)
    const unknown = delivery('pr_event', master)
    hub.push(unknown)
    await eventually(() => hub.acksFor(unknown.id).includes('done:unknown'), 'unknown')
    const { sessionId } = s.service.conversation()
    s.chats.worker = sessionId
    hub.push(delivery('pr_event', master, { event: 'check_failed', check: 'ci / test', branch: 'zomfy/fix-typo', repo: 'acme/app', number: 8 }))
    await eventually(() => s.chats.chats.get(sessionId)!.prompts.length === 1, 'woken')
    expect(s.chats.chats.get(sessionId)!.prompts[0]).toContain('acme/app#8 on zomfy/fix-typo')
    expect(s.chats.chats.get(sessionId)!.prompts[0]).toContain('check_failed: ci / test')
  })

  test('create_master_automation saves a schedule or a trigger for its own master', () => {
    const master = { id: 'b1', agent: 'claude' as const, permissionMode: 'default' as const }
    const caller = { threadRef: 'slack:T1:C1:1.2' }
    expect(toolAutomationInput(master, { name: 'Daily', prompt: 'Summarise.', schedule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0' }, caller)).toMatchObject({
      trigger: { kind: 'schedule', rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0' },
      master: { resultsTo: { ref: 'slack:T1:C1:1.2' } }
    })
    expect(
      toolAutomationInput(master, { name: 'CI', prompt: 'Fix it.', trigger: { source: 'github', kinds: ['ci_failed'] }, resultsTo: 'none' }, caller)
    ).toMatchObject({
      trigger: { kind: 'github-event', kinds: ['ci_failed'], places: [] },
      master: { resultsTo: 'none' }
    })
    expect(() => toolAutomationInput(master, { name: 'x', prompt: 'y', schedule: 'FREQ=DAILY', resultsTo: 'thread' }, { threadRef: null })).toThrow(/no thread/)
    expect(() => toolAutomationInput(master, { name: 'x', prompt: 'y' }, caller)).toThrow(/either schedule/)
    expect(() => toolAutomationInput(master, { name: 'x', prompt: 'y', schedule: 'FREQ=DAILY', resultsTo: 'nowhere:1' }, caller)).toThrow(/not a place ref/)
    expect(() => checkSourceTrigger({ kind: 'slack-message', kinds: ['pushed'], places: [] })).toThrow(/slack has no event "pushed"/)
  })
})
