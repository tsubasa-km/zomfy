// One connection owner per paired host, after T3 Code's connection supervisor (MIT): it picks a
// route, opens the device socket, speaks ACP on it, keeps the host's projects, workspaces and chats
// current, and reconnects with a jittered backoff. Screens only read its state and call through it.

import type * as acp from '@agentclientprotocol/sdk'
import {
  HARNESS_METHODS,
  HARNESS_NOTIFICATIONS,
  MASTER_METHODS,
  MASTER_NOTIFICATIONS,
  PERMISSION_ASK_NOTIFICATIONS,
  TODO_NOTIFICATIONS,
  WORKFLOW_METHODS,
  WORKFLOW_NOTIFICATIONS,
  type DeviceScope,
  type HarnessState,
  type Master,
  type PermissionAskResolved,
  type RemoteRoute,
  type SessionInfo,
  type TodoItem,
  type WorkflowRun
} from '@zomfy/protocol'
import type { AskStore } from './asks'
import { connectDevice, GatewayError, probeRoute, type FetchLike, type GatewaySocket, type SocketFactory } from './gateway-client'
import { JsonRpcPeer } from './json-rpc'
import { Observable } from './observable'
import type { DeviceKeys, RandomBytes } from './pairing'
import { probeRelay, relayDeviceId, RelaySession } from './relay-client'
import { backoffDelay, realTimers, RouteChooser, type Timers } from './routes'
import type { HostSnapshot } from './offline-cache'
import { mergeRuns } from './workflow-runs'

/** ACP's protocol version; the SDK's PROTOCOL_VERSION, kept here so the app needs no SDK runtime. */
export const ACP_PROTOCOL_VERSION = 1

/** A host this phone paired with, as it is kept in secure storage. */
export interface PairedHost {
  hostId: string
  hostName: string
  deviceId: string
  /** What the phone called itself when it paired. */
  deviceName: string
  scopes: DeviceScope[]
  /** In the offer's order: the first is preferred. */
  routes: RemoteRoute[]
  keys: DeviceKeys
  pairedAt: number
  /** The host's X25519 key from the offer, pinned for the relay's end-to-end channel (M2). */
  hostBoxPublicKey?: string
}

export type ConnectionStatus = 'connecting' | 'connected' | 'offline' | 'unpaired' | 'stopped'

export interface HostConnectionState {
  status: ConnectionStatus
  /** The route in use while connected. */
  route: RemoteRoute | null
  /** What the host granted on this connection (its `ready` frame). */
  scopes: DeviceScope[]
  error: string | null
  /** When the next reconnect attempt runs, while offline. */
  nextRetryAt: number | null
  harness: HarnessState | null
  sessions: SessionInfo[]
  /** The host's Master, with `master:read`; null without the scope, before it loads, or on a host that keeps none. */
  master: Master | null
  /** The workflow runs this phone has loaded or heard of, by id (docs/specs/mobile/catch-up-2026-12.md, change 7). */
  runs: Readonly<Record<string, WorkflowRun>>
  /** The host's Inbox To do list (change 12); null before it loads or on a host that does not share it. */
  todos: TodoItem[] | null
  /** Counts successful connects, so open chats know to replay after a reconnect. */
  generation: number
}

export interface HostConnectionDeps {
  fetch: FetchLike
  createSocket: SocketFactory
  asks: AskStore
  clientVersion: string
  timers?: Timers
  random?: () => number
  probeTimeoutMs?: number
  /** Secure random bytes, for the relay's end-to-end handshake. */
  randomBytes?: RandomBytes
  /** How long a relay connect waits for an offline host before it counts as a failed attempt. */
  relayOpenTimeoutMs?: number
  /** The host's lists as last seen (offline-cache.ts), shown until it answers (change 13). */
  cached?: HostSnapshot | null
}

/** Why the app nudges a connection (after T3 Code's connection wakeups). */
export type ConnectionWakeup = 'foreground' | 'network'

export type SessionUpdateListener = (notification: acp.SessionNotification) => void

export const NOT_CONNECTED = 'Not connected to this host'

export class HostConnection {
  readonly state: Observable<HostConnectionState>
  private readonly timers: Timers
  private readonly chooser: RouteChooser
  private readonly updateListeners = new Set<SessionUpdateListener>()
  private socket: GatewaySocket | null = null
  private peer: JsonRpcPeer | null = null
  private retryTimer: unknown = null
  private attempt = 0
  /** Bumped by every connect attempt and by stop, so stale callbacks do nothing. */
  private run = 0
  private connecting = false
  private switchTo: number | null = null
  private stopped = true
  /** The relay route's socket, kept across host-offline and channel restarts. */
  private relaySession: RelaySession | null = null

  constructor(
    readonly host: PairedHost,
    private readonly deps: HostConnectionDeps
  ) {
    this.timers = deps.timers ?? realTimers
    this.state = new Observable<HostConnectionState>({
      status: 'stopped',
      route: null,
      scopes: host.scopes,
      error: null,
      nextRetryAt: null,
      harness: deps.cached?.harness ?? null,
      sessions: deps.cached?.sessions ?? [],
      master: null,
      runs: {},
      todos: deps.cached?.todos ?? null,
      generation: 0
    })
    this.chooser = new RouteChooser({
      routes: host.routes,
      probe: async (route) =>
        route.kind === 'relay'
          ? this.relayUsable(route) && (await probeRelay(deps.fetch, route.url, deps.probeTimeoutMs ?? 3000))
          : (await probeRoute(deps.fetch, route.url, deps.probeTimeoutMs ?? 3000)).hostId === host.hostId,
      timers: this.timers,
      ...(deps.random ? { random: deps.random } : {}),
      onPreferredRecovered: (index) => {
        // A better route answers again: drop this socket and connect there.
        this.switchTo = index
        this.socket?.close()
      }
    })
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    void this.connect()
  }

  stop(): void {
    this.stopped = true
    this.run++
    this.connecting = false
    this.clearRetry()
    this.chooser.stop()
    this.teardown()
    this.relaySession?.close()
    this.relaySession = null
    this.patch({ status: 'stopped', route: null, nextRetryAt: null })
  }

  /**
   * The app came to the front or the network changed: an offline host is tried at once with the
   * backoff reset; a connected one checks that its route still answers (a socket on a network that
   * went away can look open for minutes) and looks for a better route now.
   */
  wake(_reason: ConnectionWakeup): void {
    if (this.stopped) return
    const { status, route } = this.state.get()
    if (status === 'offline') {
      this.retryNow()
      return
    }
    if (status !== 'connected' || !route) return
    this.chooser.probeNow()
    const socket = this.socket
    const check = route.kind === 'relay'
      ? probeRelay(this.deps.fetch, route.url, this.deps.probeTimeoutMs ?? 3000)
      : probeRoute(this.deps.fetch, route.url, this.deps.probeTimeoutMs ?? 3000).then((hello) => hello.hostId === this.host.hostId, () => false)
    void check.then((alive) => {
      // Still the same socket, and its route is gone: drop it, which reconnects.
      if (!alive && socket && socket === this.socket) socket.close()
    })
  }

  /** A relay route this phone can use: it needs the host's pinned key and the relay's host id. */
  private relayUsable(route: RemoteRoute): boolean {
    return Boolean(route.relayHostId && this.host.hostBoxPublicKey && this.deps.randomBytes)
  }

  private relay(route: RemoteRoute): RelaySession {
    if (!this.relaySession) {
      this.relaySession = new RelaySession({
        createSocket: this.deps.createSocket,
        identity: {
          relayUrl: route.url,
          relayHostId: route.relayHostId!,
          hostBoxPublicKey: this.host.hostBoxPublicKey!,
          relayDeviceId: relayDeviceId(this.host.deviceId),
          secretKey: this.host.keys.secretKey
        },
        deviceId: this.host.deviceId,
        random: this.deps.randomBytes!,
        // The host came back behind the relay: connect now instead of at the next retry.
        onHostOnline: () => this.retryNow()
      })
    }
    return this.relaySession
  }

  /** Try again now (the app came to the foreground, or the person asked). */
  retryNow(): void {
    if (this.stopped || this.connecting) return
    const { status } = this.state.get()
    if (status !== 'offline') return
    this.clearRetry()
    this.attempt = 0
    void this.connect()
  }

  request<T = unknown>(method: string, params?: unknown): Promise<T> {
    if (!this.peer || this.state.get().status !== 'connected') return Promise.reject(new Error(NOT_CONNECTED))
    return this.peer.request<T>(method, params)
  }

  notify(method: string, params?: unknown): void {
    if (!this.peer || this.state.get().status !== 'connected') throw new Error(NOT_CONNECTED)
    this.peer.notify(method, params)
  }

  /** Loads a project's workflow runs into `runs`; each change of a run arrives on its own after. */
  async loadRuns(projectId: string): Promise<void> {
    const runs = await this.request<WorkflowRun[]>(WORKFLOW_METHODS.workflowRunsList, { projectId })
    if (Array.isArray(runs)) this.patch({ runs: mergeRuns(this.state.get().runs, runs) })
  }

  onSessionUpdate(listener: SessionUpdateListener): () => void {
    this.updateListeners.add(listener)
    return () => this.updateListeners.delete(listener)
  }

  private patch(change: Partial<HostConnectionState>): void {
    this.state.update((s) => ({ ...s, ...change }))
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) this.timers.clearTimeout(this.retryTimer)
    this.retryTimer = null
  }

  private teardown(): void {
    if (this.socket) {
      // Closed on purpose: its close event must not schedule another reconnect.
      this.socket.onClose = () => {}
      this.socket.onMessage = () => {}
      this.socket.close()
    }
    this.socket = null
    this.peer?.close()
    this.peer = null
    this.deps.asks.dropHost(this.host.hostId)
  }

  private scheduleRetry(error: string): void {
    if (this.stopped) return
    const delay = backoffDelay(this.attempt++, this.deps.random)
    this.patch({ status: 'offline', route: null, error, nextRetryAt: this.timers.now() + delay })
    this.clearRetry()
    this.retryTimer = this.timers.setTimeout(() => {
      this.retryTimer = null
      void this.connect()
    }, delay)
  }

  private unpaired(error: GatewayError): void {
    this.stopped = true
    this.clearRetry()
    this.chooser.stop()
    this.teardown()
    this.relaySession?.close()
    this.relaySession = null
    this.patch({ status: 'unpaired', route: null, error: error.message, nextRetryAt: null })
  }

  private async connect(preferred: number | null = null): Promise<void> {
    if (this.stopped || this.connecting) return
    this.connecting = true
    const run = ++this.run
    this.patch({ status: 'connecting', nextRetryAt: null })
    try {
      const index = preferred ?? (await this.chooser.pick())
      if (run !== this.run) return
      if (index === null) {
        this.scheduleRetry('No route to the host answers')
        return
      }
      const route = this.host.routes[index]!
      let socket: GatewaySocket
      try {
        socket =
          route.kind === 'relay'
            ? await this.relay(route).open(this.deps.relayOpenTimeoutMs ?? 15_000)
            : await connectDevice(this.deps.createSocket, route.url, {
                hostId: this.host.hostId,
                deviceId: this.host.deviceId,
                secretKey: this.host.keys.secretKey
              })
        // Off the relay: its socket is not needed while a direct route works.
        if (route.kind !== 'relay' && this.relaySession) {
          this.relaySession.close()
          this.relaySession = null
        }
      } catch (error) {
        if (run !== this.run) return
        if (error instanceof GatewayError && error.unpaired) this.unpaired(error)
        else this.scheduleRetry(error instanceof Error ? error.message : String(error))
        return
      }
      if (run !== this.run) {
        socket.close()
        return
      }
      const peer = this.attach(socket, run)
      try {
        await peer.request('initialize', {
          protocolVersion: ACP_PROTOCOL_VERSION,
          clientCapabilities: {},
          clientInfo: { name: 'zomfy-android', version: this.deps.clientVersion }
        })
        const [harness, sessions, master, todos] = await Promise.all([
          peer.request<HarnessState>(HARNESS_METHODS.stateGet, {}),
          peer.request<SessionInfo[]>(HARNESS_METHODS.sessionsList, {}),
          // A host without a Master (or one that cannot say) is not a failed connect.
          socket.scopes.includes('master:read')
            ? peer.request<{ master: Master | null }>(MASTER_METHODS.masterGet, {}).then((r) => r?.master ?? null, () => null)
            : Promise.resolve(null),
          // Nor is a host that does not share its To do list with phones yet.
          peer.request<TodoItem[]>(HARNESS_METHODS.todosList, {}).then((r) => (Array.isArray(r) ? r : null), () => null)
        ])
        if (run !== this.run) return
        this.attempt = 0
        this.chooser.use(index)
        this.patch({
          status: 'connected',
          route,
          scopes: socket.scopes,
          error: null,
          harness,
          sessions,
          master,
          todos,
          generation: this.state.get().generation + 1
        })
      } catch (error) {
        if (run !== this.run) return
        this.teardown()
        this.scheduleRetry(error instanceof Error ? error.message : String(error))
      }
    } finally {
      if (run === this.run) this.connecting = false
    }
  }

  private attach(socket: GatewaySocket, run: number): JsonRpcPeer {
    const peer = new JsonRpcPeer((text) => socket.send(text))
    this.socket = socket
    this.peer = peer
    socket.onMessage = (text) => peer.receive(text)
    socket.onClose = (error) => {
      if (run !== this.run) return
      peer.close()
      this.socket = null
      this.peer = null
      this.deps.asks.dropHost(this.host.hostId)
      this.chooser.release()
      this.connecting = false
      if (error.unpaired) {
        this.unpaired(error)
        return
      }
      const switchTo = this.switchTo
      this.switchTo = null
      if (switchTo !== null) {
        void this.connect(switchTo)
        return
      }
      this.scheduleRetry(error.message)
    }
    peer.onNotification((method, params) => this.onNotification(method, params))
    peer.onRequest('session/request_permission', (params) => {
      const request = params as acp.RequestPermissionRequest
      return new Promise<acp.RequestPermissionResponse>((resolve) => {
        this.deps.asks.add(this.host.hostId, request, resolve)
      })
    })
    return peer
  }

  private onNotification(method: string, params: unknown): void {
    switch (method) {
      case 'session/update': {
        const notification = params as acp.SessionNotification
        for (const listener of [...this.updateListeners]) listener(notification)
        break
      }
      case HARNESS_NOTIFICATIONS.sessionsChanged:
        if (Array.isArray(params)) this.patch({ sessions: params as SessionInfo[] })
        break
      case HARNESS_NOTIFICATIONS.stateChanged:
        if (params && typeof params === 'object') this.patch({ harness: params as HarnessState })
        break
      case MASTER_NOTIFICATIONS.masterChanged: {
        const master = (params as { master?: unknown } | null)?.master
        if (master === null || (master && typeof master === 'object')) this.patch({ master: master as Master | null })
        break
      }
      case WORKFLOW_NOTIFICATIONS.workflowRunChanged: {
        const run = params as WorkflowRun | null
        if (run && typeof run.id === 'string') this.patch({ runs: mergeRuns(this.state.get().runs, [run]) })
        break
      }
      case TODO_NOTIFICATIONS.todosChanged:
        if (Array.isArray(params)) this.patch({ todos: params as TodoItem[] })
        break
      case PERMISSION_ASK_NOTIFICATIONS.resolved:
        this.deps.asks.resolved(this.host.hostId, params as PermissionAskResolved)
        break
    }
  }
}
