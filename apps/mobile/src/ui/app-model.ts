// The app's one model: the paired hosts (kept in secure storage), one HostConnection per host, the
// pending asks across them, and the prompts queued while a host is unreachable. Screens read it
// through the hooks in hooks.ts.

import type * as acp from '@agentclientprotocol/sdk'
import {
  HARNESS_METHODS,
  PHONE_PUSH_METHODS,
  promptNotSent,
  type ChatAgentId,
  type ChatAgentInfo,
  type ChatCatalog,
  type ChatModel,
  type Folder,
  type SessionOptions,
  type ProjectIconImage,
  type ProjectThreadAgent,
  type ProjectThreadCatalog,
  type PushKind,
  type SessionInfo,
  type SessionStatus,
  type ThreadModelOptions,
  type TodoLink
} from '@zomfy/protocol'
import Constants from 'expo-constants'
import { getRandomBytes } from 'expo-crypto'
import { File, Paths } from 'expo-file-system'
import { addNetworkStateListener } from 'expo-network'
import * as SecureStore from 'expo-secure-store'
import { AppState, Platform } from 'react-native'
import { AskStore } from '../lib/asks'
import type { FetchLike, SocketLike } from '../lib/gateway-client'
import { HostConnection, NOT_CONNECTED, type PairedHost } from '../lib/host-connection'
import { loadHosts, removeHost, saveHost, type KeyValueStore } from '../lib/host-registry'
import { Observable } from '../lib/observable'
import { ProjectIconCache } from '../lib/project-icons'
import { PromptQueue, type QueuedPrompt, type QueueStorage } from '../lib/prompt-queue'
import { OfflineCache } from '../lib/offline-cache'
import { realTimers } from '../lib/routes'
import { offlineStorage } from './offline-storage'
import { startPlace, worktreeName } from '../lib/new-thread'
import { DEFAULT_PUSH_KINDS, parsePushKinds, registration } from '../lib/push'
import { afterReport, afterSettled, followUpsAfter, givenBack, isBusy, shownStatus, STOP_RETRY_MS, type TurnLocal } from '../lib/turn-control'

const turnKey = (hostId: string, sessionId: string): string => `${hostId}/${sessionId}`

const PUSH_KINDS_KEY = 'zomfy.push-kinds'

/**
 * What push can do on this phone: `ready` with a token; `unavailable` when the build cannot get one
 * (no Firebase configuration yet, docs/specs/mobile/push.md); `denied` by the person; `unsupported`
 * on the web build; `starting` until it knows.
 */
export interface PushState {
  status: 'starting' | 'ready' | 'unavailable' | 'denied' | 'unsupported'
  token: string | null
  error: string | null
}
import { installTextCodecs } from '../lib/utf8'

installTextCodecs()

export const APP_VERSION: string = Constants.expoConfig?.version ?? '0.1.0'

const webStore: KeyValueStore = {
  get: async (key) => globalThis.localStorage?.getItem(key) ?? null,
  set: async (key, value) => globalThis.localStorage?.setItem(key, value),
  delete: async (key) => globalThis.localStorage?.removeItem(key)
}

const secureStore: KeyValueStore = {
  get: (key) => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value),
  delete: (key) => SecureStore.deleteItemAsync(key)
}

export const storage: KeyValueStore = Platform.OS === 'web' ? webStore : secureStore

export const randomBytes = (length: number): Uint8Array => getRandomBytes(length)

export const appFetch: FetchLike = (url, init) => fetch(url, init)

/** The queue and drafts are not secrets and may be long: a file, not secure storage. */
const queueStorage: QueueStorage =
  Platform.OS === 'web'
    ? { read: async () => globalThis.localStorage?.getItem('zomfy.queue') ?? null, write: async (text) => globalThis.localStorage?.setItem('zomfy.queue', text) }
    : {
        read: async () => {
          const file = new File(Paths.document, 'prompt-queue.json')
          return file.exists ? await file.text() : null
        },
        write: async (text) => {
          await new File(Paths.document, 'prompt-queue.json').write(text)
        }
      }

export const createSocket = (url: string): SocketLike => new WebSocket(url) as unknown as SocketLike

class AppModel {
  readonly hosts = new Observable<readonly PairedHost[]>([])
  readonly connections = new Observable<ReadonlyMap<string, HostConnection>>(new Map())
  readonly ready = new Observable(false)
  readonly asks = new AskStore()
  readonly queue = new PromptQueue(queueStorage)
  /** The lists and recent transcripts as last seen, for reading with no host reachable (change 13). */
  readonly offline = new OfflineCache(offlineStorage, realTimers)
  /** The start of the last queued prompt the host refused to send, for the chat to say so. */
  readonly notSent = new Observable<string | null>(null)
  /** Each chat's turn as only this phone knows it yet (turn-control.ts), by `hostId/sessionId`. */
  readonly turns = new Observable<ReadonlyMap<string, TurnLocal>>(new Map())
  /** Follow-ups a stopped or failed turn gave back to a chat's composer, for its screen to show. */
  readonly givenBackTexts = new Observable<{ hostId: string; sessionId: string; texts: string[]; seq: number } | null>(null)
  private givenBackSeq = 0
  /** Chats whose turn was stopped from this phone and has not ended yet. */
  private readonly stopped = new Set<string>()
  /** The status each chat last showed, to tell when its turn ended. */
  private readonly lastShown = new Map<string, SessionStatus>()
  /** Projects' icons, as data: URLs, for their marks. */
  readonly projectIcons = new ProjectIconCache(async (hostId, projectId) => {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().status !== 'connected') throw new Error(NOT_CONNECTED)
    const result = await connection.request<{ icon: ProjectIconImage | null }>(HARNESS_METHODS.projectIconGet, { projectId })
    return result?.icon?.dataUrl ?? null
  })
  /** Push on this phone (docs/specs/mobile/push.md): set by src/ui/push-setup.ts. */
  readonly push = new Observable<PushState>({ status: Platform.OS === 'web' ? 'unsupported' : 'starting', token: null, error: null })
  /** The kinds beyond approvals and questions the person wants pushed. */
  readonly pushKinds = new Observable<readonly PushKind[]>([...DEFAULT_PUSH_KINDS])
  private started = false
  private readonly watching = new Map<string, () => void>()
  /** The chat in front, while the app is; each host hears it so it does not push about it. */
  private screen: { hostId: string; sessionId: string } | null = null
  private inFront = true
  /** What each host was last told with setPush, with the connection it was told on. */
  private readonly pushTold = new Map<string, string>()

  async init(): Promise<void> {
    if (this.started) return
    this.started = true
    const hosts = await loadHosts(storage).catch(() => [])
    await this.queue.load()
    await this.offline.load()
    this.pushKinds.set(parsePushKinds(await storage.get(PUSH_KINDS_KEY).catch(() => null)))
    this.hosts.set(hosts)
    const map = new Map<string, HostConnection>()
    for (const host of hosts) map.set(host.hostId, this.open(host))
    this.connections.set(map)
    this.ready.set(true)
    // Back in front, or on another network: try every offline host at once rather than waiting out
    // the backoff, and check that a connected one's route still answers (T3 Code's wakeups).
    AppState.addEventListener('change', (state) => {
      if (state === 'active') for (const connection of this.connections.get().values()) connection.wake('foreground')
      // In the background nothing is on screen, so the open chat's pushes come again.
      const inFront = state === 'active'
      if (inFront !== this.inFront) {
        this.inFront = inFront
        if (this.screen) this.tellScreen(this.screen.hostId)
      }
    })
    if (Platform.OS !== 'web') {
      addNetworkStateListener(() => {
        for (const connection of this.connections.get().values()) connection.wake('network')
      })
    }
  }

  connection(hostId: string): HostConnection | undefined {
    return this.connections.get().get(hostId)
  }

  /** A Claude chat's models with their efforts, from its folder's catalog (the chat's model chip, change 9). */
  async chatCatalog(hostId: string, folderId: string): Promise<ChatModel[]> {
    const connection = this.connected(hostId)
    const catalog = await connection.request<ChatCatalog>(HARNESS_METHODS.sessionCatalog, { folderId })
    return Array.isArray(catalog?.models) ? catalog.models : []
  }

  /** The next turn's model, effort or permission mode (Claude's options, and any agent's permission mode). */
  async setChatOptions(hostId: string, sessionId: string, options: Partial<SessionOptions>): Promise<void> {
    await this.connected(hostId).request(HARNESS_METHODS.sessionSetOptions, { sessionId, options })
  }

  /** A Codex or ACP agent's own option (its model, effort, Fast mode). */
  async setAgentOption(hostId: string, sessionId: string, optionId: string, value: string): Promise<void> {
    await this.connected(hostId).request(HARNESS_METHODS.sessionSetAgentOption, { sessionId, optionId, value })
  }

  /** Stops the chat's computer use: its running driver call and its turn (change 10). Only this chat, never the host's others. */
  async stopComputerUse(hostId: string, sessionId: string): Promise<void> {
    await this.connected(hostId).request(HARNESS_METHODS.computerUseStop, { sessionId })
  }

  /** Whether the daemon resumes a usage-limited chat by itself when the limit resets (change 11). */
  async setAutoResume(hostId: string, sessionId: string, enabled: boolean, resetsAt: number | null): Promise<void> {
    await this.connected(hostId).request(HARNESS_METHODS.sessionSetAutoResume, { sessionId, enabled, resetsAt })
  }

  /** Adds a Next steps action to the host's To do list, linked back to its chat (change 12). */
  async addTodo(hostId: string, text: string, link: TodoLink): Promise<void> {
    await this.connected(hostId).request(HARNESS_METHODS.todoAdd, { text, link })
  }

  /** Checks a To do item off, or back on. */
  async setTodoDone(hostId: string, id: string, done: boolean): Promise<void> {
    await this.connected(hostId).request(HARNESS_METHODS.todoUpdate, { id, patch: { done } })
  }

  private connected(hostId: string): HostConnection {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().status !== 'connected') throw new Error(NOT_CONNECTED)
    return connection
  }

  /** Every connected host's folders, so a new worktree's name is unused on all of them, as the desktop picks it. */
  private allFolders(): Folder[] {
    return [...this.connections.get().values()].flatMap((c) => c.state.get().harness?.folders ?? [])
  }

  /** The host's agents, and for Claude or Codex the project's thread catalog for a model (New thread, change 8). */
  async chatAgents(hostId: string): Promise<ChatAgentInfo[]> {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().status !== 'connected') throw new Error(NOT_CONNECTED)
    const agents = await connection.request<ChatAgentInfo[]>(HARNESS_METHODS.chatAgentsList, {})
    return Array.isArray(agents) ? agents : []
  }

  async threadCatalog(hostId: string, projectId: string, agent: ProjectThreadAgent, model: string | null): Promise<ProjectThreadCatalog> {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().status !== 'connected') throw new Error(NOT_CONNECTED)
    return connection.request<ProjectThreadCatalog>(HARNESS_METHODS.projectThreadCatalog, { projectId, agent, model })
  }

  /**
   * Starts a thread in a project, where the desktop would (a worktree of its own, or the main
   * checkout), with the agent and, when the person changed them, the model, effort and Fast mode; then
   * sends its first message. Resolves to the new thread's id.
   */
  async startThread(hostId: string, start: { projectId: string; agent: ChatAgentId; options?: ThreadModelOptions; text: string }): Promise<string> {
    const connection = this.connection(hostId)
    const harness = connection?.state.get().harness
    if (!connection || connection.state.get().status !== 'connected' || !harness) throw new Error(NOT_CONNECTED)
    const project = harness.projects.find((p) => p.id === start.projectId)
    const place = project ? startPlace(project, harness.folders) : null
    if (!place) throw new Error('The project has no folder to start a thread in.')
    const folderId =
      'worktree' in place
        ? (await connection.request<Folder>(HARNESS_METHODS.folderCreate, { projectId: start.projectId, name: worktreeName(this.allFolders()), runSetup: true })).id
        : place.folderId
    const session = await connection.request<SessionInfo>(HARNESS_METHODS.sessionCreate, {
      folderId,
      agent: start.agent,
      ...(start.options ? { threadOptions: start.options } : {})
    })
    await this.sendOrQueue(hostId, session.id, start.text)
    return session.id
  }

  /** Answers, stops or resumes a workflow run on its host (the run sheet, change 7). */
  async runAction(hostId: string, runId: string, action: { answer: string } | 'stop' | 'resume'): Promise<void> {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().status !== 'connected') throw new Error(NOT_CONNECTED)
    if (action === 'stop') await connection.request(HARNESS_METHODS.workflowRunStop, { runId })
    else if (action === 'resume') await connection.request(HARNESS_METHODS.workflowRunResume, { runId })
    else await connection.request(HARNESS_METHODS.workflowRunAnswer, { runId, text: action.answer })
  }

  /** Makes sure a run is known: loads the runs of the given project, else of each of the host's projects until it turns up. */
  async findRun(hostId: string, runId: string, projectId?: string | null): Promise<void> {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().runs[runId]) return
    const projects = connection.state.get().harness?.projects.map((p) => p.id) ?? []
    for (const id of projectId ? [projectId, ...projects.filter((p) => p !== projectId)] : projects) {
      await connection.loadRuns(id).catch(() => undefined)
      if (connection.state.get().runs[runId]) return
    }
  }

  /** Pins, archives or renames a thread on its host (the Projects tab's long-press sheet, change 5). */
  async changeThread(hostId: string, sessionId: string, change: { pinned: boolean } | { archived: boolean } | { title: string }): Promise<void> {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().status !== 'connected') throw new Error(NOT_CONNECTED)
    if ('pinned' in change) await connection.request(HARNESS_METHODS.sessionSetPinned, { sessionId, pinned: change.pinned })
    else if ('archived' in change) await connection.request(HARNESS_METHODS.sessionSetArchived, { sessionId, archived: change.archived })
    else await connection.request(HARNESS_METHODS.sessionRename, { sessionId, title: change.title })
  }

  /** push-setup.ts reports what push can do on this phone; each connected host hears a new token. */
  setPush(state: PushState): void {
    this.push.set(state)
    for (const hostId of this.connections.get().keys()) void this.tellPush(hostId)
  }

  async setPushKinds(kinds: readonly PushKind[]): Promise<void> {
    this.pushKinds.set([...kinds])
    await storage.set(PUSH_KINDS_KEY, JSON.stringify(kinds)).catch(() => undefined)
    for (const hostId of this.connections.get().keys()) void this.tellPush(hostId)
  }

  /** The Chat screen came to the front (a chat) or left it (null). */
  setScreen(screen: { hostId: string; sessionId: string } | null): void {
    const before = this.screen
    this.screen = screen
    if (before && before.hostId !== screen?.hostId) this.tellScreen(before.hostId)
    if (screen) this.tellScreen(screen.hostId)
  }

  private tellScreen(hostId: string): void {
    const connection = this.connection(hostId)
    if (connection?.state.get().status !== 'connected') return
    const sessionId = this.inFront && this.screen?.hostId === hostId ? this.screen.sessionId : null
    connection.request(PHONE_PUSH_METHODS.onScreen, { sessionId }).catch(() => undefined)
  }

  /** Tells a connected host this phone's push token and kinds, once per change and per connect. */
  private async tellPush(hostId: string): Promise<void> {
    const connection = this.connection(hostId)
    const state = connection?.state.get()
    const token = this.push.get().token
    if (!connection || state?.status !== 'connected') return
    const { params, key } = registration(token, this.pushKinds.get())
    const told = `${state.generation}:${key}`
    if (this.pushTold.get(hostId) === told) return
    // Without a token there is nothing to tell a host that never heard one.
    if (!token && !this.pushTold.has(hostId)) return
    this.pushTold.set(hostId, told)
    await connection.request(PHONE_PUSH_METHODS.setPush, params).catch(() => this.pushTold.delete(hostId))
  }

  /** Keeps a newly paired host (replacing an older pairing with it) and connects. */
  async addHost(host: PairedHost): Promise<void> {
    await saveHost(storage, host)
    this.connection(host.hostId)?.stop()
    this.asks.dropHost(host.hostId)
    this.hosts.update((list) => [...list.filter((h) => h.hostId !== host.hostId), host])
    const map = new Map(this.connections.get())
    map.set(host.hostId, this.open(host))
    this.connections.set(map)
  }

  /** Forgets the host and its keys on this phone. */
  async unpair(hostId: string): Promise<void> {
    this.connection(hostId)?.stop()
    this.watching.get(hostId)?.()
    this.watching.delete(hostId)
    this.asks.dropHost(hostId)
    await this.queue.dropHost(hostId)
    await this.offline.dropHost(hostId)
    await removeHost(storage, hostId)
    this.hosts.update((list) => list.filter((h) => h.hostId !== hostId))
    const map = new Map(this.connections.get())
    map.delete(hostId)
    this.connections.set(map)
  }

  /** A chat's status as shown: working while a prompt this phone sent is on its way (turn-control.ts). */
  shownStatus(hostId: string, sessionId: string): SessionStatus | undefined {
    const reported = this.connection(hostId)?.state.get().sessions.find((s) => s.id === sessionId)?.status
    return shownStatus(reported, this.turns.get().get(turnKey(hostId, sessionId)))
  }

  /**
   * Sends a prompt now, or queues it: while the host is unreachable, and while the chat's turn is on
   * (a follow-up goes when the turn ends, as the desktop queues it; sent at once it would replace the turn).
   */
  async sendOrQueue(hostId: string, sessionId: string, text: string): Promise<'sent' | 'queued'> {
    const connection = this.connection(hostId)
    await this.queue.add(hostId, sessionId, text)
    if (!connection || connection.state.get().status !== 'connected' || isBusy(this.shownStatus(hostId, sessionId))) return 'queued'
    void this.flush(hostId)
    return 'sent'
  }

  /** Stops a chat's turn: "Stopping…" until it ends, Stop again after 12 s; its follow-ups go back to the composer. */
  stop(hostId: string, sessionId: string): void {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().status !== 'connected') throw new Error(NOT_CONNECTED)
    connection.notify('session/cancel', { sessionId })
    const key = turnKey(hostId, sessionId)
    this.stopped.add(key)
    this.patchTurn(key, (local) => ({ ...local, stoppingUntil: Date.now() + STOP_RETRY_MS }))
    // Past the wait the button offers Stop again: the state changes then, not only when the host speaks.
    setTimeout(() => this.turns.update((map) => new Map(map)), STOP_RETRY_MS + 50)
    void this.giveBack(hostId, sessionId)
  }

  private patchTurn(key: string, change: (local: TurnLocal | undefined) => TurnLocal | undefined): void {
    this.turns.update((map) => {
      const next = new Map(map)
      const local = change(map.get(key))
      if (local) next.set(key, local)
      else next.delete(key)
      return next
    })
  }

  /** A chat's queued follow-ups back into its composer, ahead of what is written there. */
  private async giveBack(hostId: string, sessionId: string): Promise<void> {
    const taken = await this.queue.take(hostId, sessionId)
    if (taken.length === 0) return
    const texts = taken.map((p) => p.text)
    await this.queue.setDraft(hostId, sessionId, givenBack(texts, this.queue.draft(hostId, sessionId)))
    this.givenBackSeq++
    this.givenBackTexts.set({ hostId, sessionId, texts, seq: this.givenBackSeq })
  }

  /** Each host report: what the phone knew ends, and a turn that ended sends or gives back its follow-ups. */
  private heard(hostId: string, sessions: readonly SessionInfo[]): void {
    for (const session of sessions) {
      const key = turnKey(hostId, session.id)
      const before = this.lastShown.get(key)
      this.patchTurn(key, (local) => afterReport(local, session.status))
      const now = shownStatus(session.status, this.turns.get().get(key))
      this.lastShown.set(key, now ?? session.status)
      const outcome = followUpsAfter(before, now ?? session.status, this.stopped.has(key))
      if (!isBusy(now)) this.stopped.delete(key)
      if (outcome === 'send') void this.flush(hostId)
      else if (outcome === 'give-back') void this.giveBack(hostId, session.id)
    }
  }

  private async flush(hostId: string): Promise<void> {
    const connection = this.connection(hostId)
    if (!connection) return
    const send = async (prompt: QueuedPrompt): Promise<'sent' | 'retry'> => {
      if (connection.state.get().status !== 'connected') return 'retry'
      const key = turnKey(hostId, prompt.sessionId)
      this.patchTurn(key, (local) => ({ ...local, pendingSince: Date.now() }))
      try {
        const result = await connection.request<acp.PromptResponse>('session/prompt', {
          sessionId: prompt.sessionId,
          prompt: [{ type: 'text', text: prompt.text }]
        })
        // Refused by the host (it did not reach the agent): written again by hand, not retried in a loop.
        if (promptNotSent(result?._meta ?? null)) this.notSent.set(`${prompt.text.slice(0, 60)}`)
        return 'sent'
      } catch (error) {
        // Not connected when it was asked: it never left the phone. Lost mid-turn: it may have run.
        return error instanceof Error && error.message === NOT_CONNECTED ? 'retry' : 'sent'
      } finally {
        // The request settled: the host's reports are the truth again.
        this.patchTurn(key, afterSettled)
      }
    }
    // A chat whose turn is on keeps its follow-ups until the turn ends.
    await this.queue.flush(hostId, send, (prompt) => !isBusy(this.shownStatus(hostId, prompt.sessionId)))
  }

  private open(host: PairedHost): HostConnection {
    const connection = new HostConnection(host, {
      fetch: appFetch,
      createSocket,
      asks: this.asks,
      clientVersion: APP_VERSION,
      randomBytes,
      cached: this.offline.host(host.hostId)
    })
    this.watching.get(host.hostId)?.()
    // Each connect sends what was queued while away, in order.
    let generation = -1
    let sessions: readonly SessionInfo[] | null = null
    let kept: unknown[] = []
    this.watching.set(
      host.hostId,
      connection.state.subscribe(() => {
        const state = connection.state.get()
        if (state.sessions !== sessions) {
          sessions = state.sessions
          this.heard(host.hostId, state.sessions)
        }
        // What the host reports is kept for reading offline; what came from the cache is not written back.
        const lists = [state.harness, state.sessions, state.todos]
        if (state.status === 'connected' && lists.some((list, i) => list !== kept[i])) {
          kept = lists
          this.offline.saveHost(host.hostId, { harness: state.harness, sessions: state.sessions, todos: state.todos })
        }
        if (state.status !== 'connected' || state.generation === generation) return
        generation = state.generation
        void this.flush(host.hostId)
        void this.tellPush(host.hostId)
        if (this.screen?.hostId === host.hostId) this.tellScreen(host.hostId)
      })
    )
    connection.start()
    return connection
  }
}

export const app = new AppModel()
