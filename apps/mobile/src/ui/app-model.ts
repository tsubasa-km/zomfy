// The app's one model: the paired hosts (kept in secure storage), one HostConnection per host, the
// pending asks across them, and the prompts queued while a host is unreachable. Screens read it
// through the hooks in hooks.ts.

import type * as acp from '@agentclientprotocol/sdk'
import { HARNESS_METHODS, PHONE_PUSH_METHODS, promptNotSent, type ProjectIconImage, type PushKind } from '@zomfy/protocol'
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
import { DEFAULT_PUSH_KINDS, parsePushKinds, registration } from '../lib/push'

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
  /** The start of the last queued prompt the host refused to send, for the chat to say so. */
  readonly notSent = new Observable<string | null>(null)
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
    await removeHost(storage, hostId)
    this.hosts.update((list) => list.filter((h) => h.hostId !== hostId))
    const map = new Map(this.connections.get())
    map.delete(hostId)
    this.connections.set(map)
  }

  /** Sends a prompt now, or queues it while the host is unreachable. */
  async sendOrQueue(hostId: string, sessionId: string, text: string): Promise<'sent' | 'queued'> {
    const connection = this.connection(hostId)
    if (!connection || connection.state.get().status !== 'connected') {
      await this.queue.add(hostId, sessionId, text)
      return 'queued'
    }
    await this.queue.add(hostId, sessionId, text)
    void this.flush(hostId)
    return 'sent'
  }

  private async flush(hostId: string): Promise<void> {
    const connection = this.connection(hostId)
    if (!connection) return
    await this.queue.flush(hostId, async (prompt: QueuedPrompt) => {
      if (connection.state.get().status !== 'connected') return 'retry'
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
      }
    })
  }

  private open(host: PairedHost): HostConnection {
    const connection = new HostConnection(host, {
      fetch: appFetch,
      createSocket,
      asks: this.asks,
      clientVersion: APP_VERSION,
      randomBytes
    })
    this.watching.get(host.hostId)?.()
    // Each connect sends what was queued while away, in order.
    let generation = -1
    this.watching.set(
      host.hostId,
      connection.state.subscribe(() => {
        const state = connection.state.get()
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
