// The Master on this host (docs/specs/master/overview.md): its record and home, the
// `_harness/master/*` and `_harness/relay/*` methods' work, chats with the Master from Zomfy itself,
// and — when a relay is paired — the connector client, started with the daemon, whose deliveries
// become chats and turns.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import {
  MASTER_NOTIFICATIONS,
  type AccessRequest,
  type ChatPermissionMode,
  type Master,
  type MasterAsker,
  type MasterChatFrom,
  type MasterNotice,
  type MasterSettings,
  type MasterSource,
  type RelayStatus,
  type RelayWindowAction,
  type SessionInfo,
  RELAY_WINDOW_ACTIONS
} from '@zomfy/protocol'
import { parseRef, SOURCES, type Delivery } from '@zomfy/relay-contract'
import type * as acp from '@agentclientprotocol/sdk'
import type { AskEveryClient } from './ask-every-client'
import type { AutomationService } from './automation-service'
import { MasterRuns } from './master-runs'
import { ConnectorClient, type ConnectorClientOptions } from './connector-client'
import { Outbox, outboxDir } from './connector-outbox'
import { ReceiptStore, receiptsPath } from './connector-receipts'
import { loadOrCreateHostKey, pairWithRelay, readRelayConfig, unpairRelay } from './relay-pairing'
import { MasterDeliveries, linksPath, type MasterChats, type MasterTurnResult } from './master-deliveries'
import { masterPath, MasterStore, helloBot } from './master-store'
import { defaultMasterDir, writeMasterHome } from './master-home'

/** The Master never creates projects (docs/specs/master/overview.md): its home is a place of no project. */
export interface MasterFolders {
  folderPath(folderId: string): string | null
  /** The workspace whose folder is `path`; a folder no workspace has is added as a place of no project, never as a project. */
  homeAtPath(path: string): Promise<{ id: string }>
  /** Turns the project that is only this folder into a place of no project; false when the folder is in no project. */
  leaveProject(folderId: string): Promise<boolean>
}

/** The chats layer, plus what the one conversation needs (docs/specs/master/overview.md#one-conversation). */
export interface MasterServiceChats extends Omit<MasterChats, 'create'> {
  create(master: Master, init: { title: string; from?: MasterChatFrom; permissionMode?: ChatPermissionMode }): string
  /** The person's most recently active Master chat started in Zomfy, the first conversation's choice; null when none. */
  adoptable(): string | null
  /** Whether the chat is in the Master's home folder. */
  inHome(sessionId: string, master: Master): boolean
  /** Moves the chat, id and transcript kept, into the Master's home folder once no turn runs there. */
  moveHome(sessionId: string, master: Master): Promise<void>
  /** The conversation takes the Master's agent and model. */
  follow(sessionId: string, master: Master): Promise<void>
  /** Clears the chat's agent context in place and marks the transcript there. */
  fresh(sessionId: string): Promise<void>
  /** The worker chat whose workspace is that branch at that commit (a `pr_event`), or null. */
  prWorker?(branch: string, headSha: string): Promise<string | null>
}

export interface MasterServiceOptions {
  /** Zomfy's home (`~/.zomfy`): master.json, relay/ and connector/. */
  home: string
  /** The Master's home; `~/zomfy/master` by default. */
  masterDir?: string
  /** A WSL or SSH host the desktop app started: it keeps no Master (docs/specs/master/overview.md decision 1). */
  remoteHost?: boolean
  folders: MasterFolders
  chats: MasterServiceChats
  broadcast(method: string, params: unknown): void
  hostName?: string
  log?: (message: string) => void
  /** Every permission ask; a Master chat's are mirrored to its source and answered from there. */
  asks?: Pick<AskEveryClient, 'observe' | 'answer'>
  /** Where a source's attachments are saved; `<home>/attachments/master` by default. */
  attachmentsDir?: string
  /** For tests. */
  fetch?: typeof fetch
  link?: ConnectorClientOptions['link']
  /** The link's other channels (the phone relay). */
  channels?: ConnectorClientOptions['channels']
}

/**
 * The first conversation's choice among the Master's chats: the person's most recently active one
 * started in Zomfy (no source, or `@master` from another chat), the former bots' included; never a
 * helper, a side chat, an archived chat or a conversation from a source. Null when there is none.
 */
export function adoptableConversation(sessions: readonly Pick<SessionInfo, 'id' | 'origin' | 'masterFrom' | 'parentId' | 'sideOf' | 'archived' | 'createdAt' | 'lastActivityAt'>[]): string | null {
  const own = sessions
    .filter((s) => s.origin === 'master' && !s.parentId && !s.sideOf && !s.archived && (!s.masterFrom || s.masterFrom.source === 'zomfy'))
    .sort((a, b) => (b.lastActivityAt ?? b.createdAt) - (a.lastActivityAt ?? a.createdAt))
  return own[0]?.id ?? null
}

const UNPAIRED: RelayStatus = {
  state: 'unpaired',
  relayUrl: null,
  hostId: null,
  sources: [],
  lastConnectedAt: null,
  retryAt: null,
  error: null
}

export class MasterService {
  readonly store: MasterStore
  readonly deliveries: MasterDeliveries
  private client: ConnectorClient | null = null
  private receipts: ReceiptStore | null = null
  private readonly masterDir: string
  private automations: AutomationService | null = null
  readonly runs: MasterRuns
  /** The last turn queued in each chat this service runs turns in. */
  private readonly turns = new Map<string, Promise<MasterTurnResult>>()
  /** The conversation's move into the home, while it runs. */
  private homing: { sessionId: string; done: Promise<void> } | null = null

  constructor(private readonly options: MasterServiceOptions) {
    this.masterDir = options.masterDir ?? defaultMasterDir()
    this.store = new MasterStore(masterPath(options.home))
    this.deliveries = new MasterDeliveries({
      master: (botId) => this.store.byId(botId),
      chats: {
        create: (master, init) => this.openChat(master, init),
        exists: (sessionId) => options.chats.exists(sessionId),
        busy: (sessionId) => options.chats.busy(sessionId),
        waitIdle: (sessionId) => options.chats.waitIdle(sessionId),
        run: (sessionId, text) => options.chats.run(sessionId, text),
        stop: (sessionId) => options.chats.stop(sessionId),
        ...(options.chats.mark ? { mark: (sessionId: string) => options.chats.mark!(sessionId) } : {}),
        ...(options.chats.resultSince ? { resultSince: (sessionId: string, at: number) => options.chats.resultSince!(sessionId, at) } : {})
      },
      emit: (event) => this.events().queueEvent(event),
      accessRequest: (request) => {
        this.store.addAccessRequest({ ...request, createdAt: Date.now() })
        this.options.broadcast(MASTER_NOTIFICATIONS.accessRequestsChanged, { requests: this.store.accessRequests() })
      },
      linksPath: linksPath(options.home),
      log: options.log,
      answerAsk: (askId, response) => options.asks?.answer(askId, response) ?? false,
      action: (verb, ref, args, key) => this.relayAction(verb, ref, args, key),
      rulePrompts: (botId, ruleIds) => this.runs.rulePrompts(botId, ruleIds),
      download: (delivery, attachment) => this.download(delivery, attachment),
      other: (delivery) => this.runs.handle(delivery)
    })
    this.runs = new MasterRuns({
      master: () => this.store.get(),
      automations: () => this.automations,
      conversation: () => this.conversationId(this.store.require()),
      exists: (sessionId) => options.chats.exists(sessionId),
      busy: (sessionId) => options.chats.busy(sessionId),
      waitIdle: (sessionId) => options.chats.waitIdle(sessionId),
      run: (sessionId, text) => this.queueTurn(sessionId, text),
      conversationOf: (sessionId) => this.deliveries.conversationOf(sessionId),
      action: (verb, ref, args, key) => this.relayAction(verb, ref, args, key),
      ...(options.chats.prWorker ? { prWorker: (branch: string, sha: string) => options.chats.prWorker!(branch, sha) } : {}),
      notice: (notice) => {
        this.store.addNotice({ ...notice, kind: 'webhook_alert', createdAt: Date.now() })
        this.options.broadcast(MASTER_NOTIFICATIONS.noticesChanged, { notices: this.store.notices() })
      },
      log: options.log
    })
    options.asks?.observe(this.deliveries.prompts)
    this.store.onChange(() => {
      this.options.broadcast(MASTER_NOTIFICATIONS.masterChanged, { master: this.store.get() })
      this.client?.botsChanged()
    })
  }

  /** Connects to the relay when this host is paired; the Master answers in Zomfy either way. */
  start(): void {
    if (readRelayConfig(this.options.home)) this.startClient()
  }

  stop(): void {
    this.client?.stop()
    this.client = null
    this.receipts?.close()
    this.receipts = null
  }

  // The Master

  get(): Master | null {
    return this.store.get()
  }

  /**
   * At start: former bot homes the migration left as projects become places of no project, then, on
   * the desktop computer only, the Master's home is registered as a place and its files written. A WSL
   * or SSH host keeps no Master. Returns the Master, or null.
   */
  async prepare(): Promise<Master | null> {
    for (const folderId of this.store.homesToLeave()) {
      try {
        await this.options.folders.leaveProject(folderId)
      } catch (error) {
        this.options.log?.(`master: a former bot home stays a project: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    this.store.clearHomesToLeave()
    if (this.options.remoteHost) return null
    mkdirSync(this.masterDir, { recursive: true })
    const folder = await this.options.folders.homeAtPath(this.masterDir)
    const master = this.store.ensure(folder.id)
    writeMasterHome(this.masterDir, master)
    return master
  }

  /** New settings; a new agent or model is the conversation's too, so it is refused while a turn runs there. */
  async update(patch: MasterSettings): Promise<Master> {
    const before = this.store.require()
    const conversation = before.conversationId && this.options.chats.exists(before.conversationId) ? before.conversationId : null
    const runsOn = (patch.agent !== undefined && patch.agent !== before.agent) || (patch.model !== undefined && patch.model !== before.model)
    if (conversation && runsOn && this.options.chats.busy(conversation)) throw new Error(`Wait for ${before.name}'s turn to end before changing its agent or model`)
    const master = this.store.update(patch)
    const path = this.homePath(master)
    if (path) writeMasterHome(path, master)
    if (conversation && runsOn) await this.options.chats.follow(conversation, master)
    return master
  }

  pause(paused: boolean): Master {
    return this.store.setPaused(paused)
  }

  setAskers(source: MasterSource, askers: MasterAsker[]): Master {
    return this.store.setAskers(source, askers)
  }

  accessRequests(): AccessRequest[] {
    return this.store.accessRequests()
  }

  /** The person's answer; the source tells the requester (`access-answered`). */
  answerAccessRequest(id: string, allow: boolean): void {
    const request = this.store.answerAccessRequest(id, allow)
    this.options.broadcast(MASTER_NOTIFICATIONS.accessRequestsChanged, { requests: this.store.accessRequests() })
    const master = this.store.get()
    if (request.conversation && master) {
      this.events().queueEvent({
        kind: 'access-answered',
        conversation: request.conversation,
        botId: master.id,
        requester: request.requester,
        allowed: allow
      })
    }
  }

  notices(): MasterNotice[] {
    return this.store.notices()
  }

  dismissNotice(id: string): void {
    this.store.dismissNotice(id)
    this.options.broadcast(MASTER_NOTIFICATIONS.noticesChanged, { notices: this.store.notices() })
  }

  /** The automations the Master's schedules and triggers are; the rules they make go in `hello`. */
  setAutomations(automations: AutomationService): void {
    this.automations = automations
    automations.setMasterRunner(this.runs)
    automations.onRulesChanged(() => this.client?.botsChanged())
  }

  /** A relay action a window asked for (the Master's hooks, members for Who can ask). */
  async windowAction(verb: RelayWindowAction, ref: string | undefined, args: Record<string, unknown>): Promise<unknown> {
    if (!(RELAY_WINDOW_ACTIONS as readonly string[]).includes(verb)) throw new Error(`${verb} is not an action a window may ask for`)
    if (ref !== undefined && !parseRef(ref)) throw new Error(`Not a place: ${ref}`)
    return this.relayAction(verb, ref, args)
  }

  /** An update in one of this host's chats: a Master turn's activity and the person's own words. */
  sessionUpdate(sessionId: string, update: acp.SessionUpdate): void {
    this.deliveries.update(sessionId, update)
  }

  private relayAction(verb: Parameters<ConnectorClient['action']>[0], ref: string | undefined, args: Record<string, unknown>, key?: string): Promise<unknown> {
    if (!this.client) return Promise.reject(new Error('Zomfy Relay is not paired on this host'))
    return this.client.action(verb, ref, args, key)
  }

  /** A Slack file of a `start`, downloaded through the relay (the bot token stays there) into this host's attachments. */
  private async download(delivery: Extract<Delivery, { kind: 'start' }>, attachment: Extract<Delivery, { kind: 'start' }>['attachments'][number]): Promise<string | null> {
    if (delivery.conversation.source !== 'slack') return null
    const fileId = /\/files\/[^/]+\/(F[A-Z0-9]+)/.exec(new URL(attachment.url).pathname)?.[1] ?? /\b(F[A-Z0-9]{6,})\b/.exec(attachment.url)?.[1]
    if (!fileId) return null
    const result = (await this.relayAction('read', delivery.placeId, { download: fileId })) as { base64?: string; name?: string }
    if (typeof result?.base64 !== 'string') return null
    const dir = join(this.options.attachmentsDir ?? join(this.options.home, 'attachments', 'master'), delivery.id.replace(/[^\w.-]/g, '_'))
    mkdirSync(dir, { recursive: true })
    const name = (result.name ?? attachment.name).replace(/[\\/:*?"<>|]/g, '_').slice(0, 200) || fileId
    const path = join(dir, name)
    writeFileSync(path, Buffer.from(result.base64, 'base64'))
    return path
  }

  /**
   * The person's one conversation with the Master (docs/specs/master/overview.md#one-conversation); with
   * `text`, a turn there after any running one. No relay needed.
   */
  conversation(text?: string, fromSessionId?: string): { sessionId: string } {
    const master = this.store.require()
    const prompt = text?.trim()
    if (prompt && master.paused) throw new Error(`${master.name} is paused`)
    const sessionId = this.conversationId(master)
    if (prompt) {
      const asked = fromSessionId ? `[Asked from another Zomfy chat (zomfy:${fromSessionId})]\n\n${prompt}` : prompt
      void this.queueTurn(sessionId, asked).catch((error) => this.options.log?.(`master chat ${sessionId}: ${String(error)}`))
    }
    return { sessionId }
  }

  /** Clears the conversation's agent context in place; refused while a turn runs there. */
  async fresh(): Promise<void> {
    const sessionId = this.store.require().conversationId
    if (!sessionId || !this.options.chats.exists(sessionId)) return
    if (this.options.chats.busy(sessionId) || this.turns.has(sessionId) || this.homing?.sessionId === sessionId) throw new Error('Wait for the turn to end before a fresh start')
    await this.options.chats.fresh(sessionId)
  }

  /**
   * The conversation's id, made when there is none. Nothing here waits, so two windows, or a window
   * and the phone, asking at once get the same chat. The first time, the person's newest Zomfy chat
   * with the Master becomes it; a conversation that was deleted is followed by a new chat.
   */
  private conversationId(master: Master): string {
    if (master.conversationId && this.options.chats.exists(master.conversationId)) {
      this.toHome(master.conversationId, master)
      return master.conversationId
    }
    const adopted = master.conversationId === null ? this.options.chats.adoptable() : null
    const sessionId = adopted ?? this.openChat(master, { title: master.name })
    this.store.setConversation(sessionId)
    if (adopted) this.toHome(adopted, master)
    return sessionId
  }

  /**
   * An adopted chat (a former bot's, say) works in the Master's home from now on: its rules, memory
   * and change 4's limits are there. One move at a time; turns queued meanwhile wait for it, and a
   * move that fails (helpers still running in the chat's folder) is tried again at the next use.
   */
  private toHome(sessionId: string, master: Master): void {
    if (this.homing || this.options.chats.inHome(sessionId, master)) return
    const done = this.options.chats
      .moveHome(sessionId, master)
      .catch((error) => this.options.log?.(`master: the conversation stays where it is for now: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => {
        this.homing = null
      })
    this.homing = { sessionId, done }
  }

  /** A turn in a chat, after the turns queued there before it and whatever runs there now. */
  private queueTurn(sessionId: string, text: string): Promise<MasterTurnResult> {
    const before = this.turns.get(sessionId) ?? Promise.resolve(null)
    const next = before
      .catch(() => null)
      .then(async () => {
        if (this.homing?.sessionId === sessionId) await this.homing.done
        while (this.options.chats.busy(sessionId)) await this.options.chats.waitIdle(sessionId)
        return this.options.chats.run(sessionId, text)
      })
    this.turns.set(sessionId, next)
    const clear = () => {
      if (this.turns.get(sessionId) === next) this.turns.delete(sessionId)
    }
    next.then(clear, clear)
    return next
  }

  // The relay

  relayStatus(): RelayStatus {
    if (this.client) return this.client.status()
    const config = readRelayConfig(this.options.home)
    return config ? { ...UNPAIRED, state: 'offline', relayUrl: config.relayUrl, hostId: config.hostId } : UNPAIRED
  }

  async relayPair(params: { relayUrl: string; setupCode?: string; invite?: string; hostName?: string }): Promise<RelayStatus> {
    if (!params.setupCode?.trim() && !params.invite?.trim()) throw new Error('Paste the setup code or a host invite')
    this.stop()
    await pairWithRelay(this.options.home, {
      relayUrl: params.relayUrl,
      setupCode: params.setupCode,
      invite: params.invite,
      hostName: params.hostName?.trim() || this.hostName(),
      fetch: this.options.fetch
    })
    this.startClient()
    return this.relayStatus()
  }

  relayUnpair(): RelayStatus {
    this.stop()
    unpairRelay(this.options.home)
    const status = this.relayStatus()
    this.options.broadcast(MASTER_NOTIFICATIONS.relayStatusChanged, status)
    return status
  }

  /** The running client, for tests. */
  get connector(): ConnectorClient | null {
    return this.client
  }

  private hostName() {
    return this.options.hostName ?? hostname()
  }

  /** Events go to the outbox even with no client: they are sent once a relay links. */
  private events(): { queueEvent: ConnectorClient['queueEvent'] } {
    if (this.client) return this.client
    if (!readRelayConfig(this.options.home)) return { queueEvent: () => undefined }
    const outbox = new Outbox(outboxDir(this.options.home))
    return { queueEvent: (event) => outbox.add(event) }
  }

  private startClient() {
    const config = readRelayConfig(this.options.home)
    if (!config || this.client) return
    this.receipts = new ReceiptStore(receiptsPath(this.options.home))
    this.client = new ConnectorClient({
      config,
      key: loadOrCreateHostKey(this.options.home),
      host: { id: config.hostId, name: this.hostName(), kind: 'desktop' },
      receipts: this.receipts,
      // The relay's one bot is the Master, its default (the relay contract keeps its names).
      bots: () => {
        const master = this.store.get()
        return master ? [helloBot(master)] : []
      },
      rules: () => this.automations?.masterRules() ?? [],
      sources: () => [...SOURCES],
      handle: (delivery) => this.deliveries.handle(delivery),
      outbox: new Outbox(outboxDir(this.options.home)),
      snapshot: () => this.deliveries.snapshot(),
      onStatus: (status) => this.options.broadcast(MASTER_NOTIFICATIONS.relayStatusChanged, status),
      log: this.options.log,
      fetch: this.options.fetch,
      link: this.options.link,
      channels: this.options.channels
    })
    this.client.start()
  }

  private homePath(master: Master): string | null {
    return this.options.folders.folderPath(master.homeFolderId)
  }

  /** A chat in the Master's home. */
  private openChat(master: Master, init: { title: string; from?: MasterChatFrom; permissionMode?: ChatPermissionMode }): string {
    const path = this.homePath(master)
    if (!path || !existsSync(path)) throw new Error(`${master.name}'s home folder is missing`)
    return this.options.chats.create(master, init)
  }
}
