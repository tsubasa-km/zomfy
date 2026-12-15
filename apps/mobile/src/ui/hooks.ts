import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ChatSession, type ChatState } from '../lib/chat-session'
import type { HostConnection, HostConnectionState } from '../lib/host-connection'
import type { Project } from '@zomfy/protocol'
import { inboxEntries, type InboxEntry } from '../lib/inbox'
import { nowList, type NowItem } from '../lib/now-list'
import { Observable } from '../lib/observable'
import { ProjectIconCache } from '../lib/project-icons'
import { app } from './app-model'

export function useObservable<T>(observable: Observable<T>): T {
  return useSyncExternalStore(observable.subscribe, observable.get, observable.get)
}

const idle = new Observable<HostConnectionState | null>(null)

export function useConnection(hostId: string | undefined): HostConnection | undefined {
  const connections = useObservable(app.connections)
  return hostId ? connections.get(hostId) : undefined
}

export function useConnectionState(connection: HostConnection | undefined): HostConnectionState | null {
  return useObservable<HostConnectionState | null>(connection?.state ?? idle)
}

export const useAsks = () => useObservable(app.asks.asks)

export function useHost(hostId: string | undefined) {
  const hosts = useObservable(app.hosts)
  return useMemo(() => hosts.find((h) => h.hostId === hostId), [hosts, hostId])
}

const emptyChat = new Observable<ChatState>({ items: [], loading: false, error: null, sending: false })

/** The open chat's transcript, loaded and kept live while the screen shows it. */
export function useChatSession(connection: HostConnection | undefined, sessionId: string | undefined) {
  const [chat, setChat] = useState<ChatSession | null>(null)
  useEffect(() => {
    if (!connection || !sessionId) return
    const session = new ChatSession(connection, sessionId)
    session.open()
    setChat(session)
    // Offline reading (change 13): the transcript as last seen until the host's load replaces it,
    // and each loaded transcript kept for next time.
    const hostId = connection.host.hostId
    void app.offline.transcript(hostId, sessionId).then((items) => items && session.showCached(items))
    const off = session.state.subscribe(() => {
      const { items, loading, error } = session.state.get()
      if (!loading && !error && items.length > 0) app.offline.saveTranscript(hostId, sessionId, items)
    })
    return () => {
      off()
      session.close()
    }
  }, [connection, sessionId])
  const state = useObservable(chat?.state ?? emptyChat)
  return { chat, state }
}

/** Re-renders every `ms`, for countdowns. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}

/** Every host's connection state, re-rendering when any of them changes. */
export function useAllConnectionStates(): ReadonlyMap<string, HostConnectionState> {
  const connections = useObservable(app.connections)
  const store = useMemo(() => {
    let cached: { states: HostConnectionState[]; map: Map<string, HostConnectionState> } | null = null
    return {
      subscribe: (listener: () => void) => {
        const offs = [...connections.values()].map((c) => c.state.subscribe(listener))
        return () => offs.forEach((off) => off())
      },
      get: () => {
        const states = [...connections.values()].map((c) => c.state.get())
        if (cached && cached.states.length === states.length && cached.states.every((s, i) => s === states[i])) return cached.map
        cached = { states, map: new Map([...connections.keys()].map((id, i) => [id, states[i]!])) }
        return cached.map
      }
    }
  }, [connections])
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

/** The Inbox's items across connected hosts (change 12); re-read each 30 s so checked-off items leave. */
export function useInbox(): InboxEntry[] {
  const states = useAllConnectionStates()
  const tick = useNow(30_000)
  return useMemo(
    () => inboxEntries([...states].map(([hostId, state]) => ({ hostId, todos: state.todos, sessions: state.sessions })), tick),
    [states, tick]
  )
}

/** What needs the person across every host, for the Now screen (re-sorted each minute for Quiet). */
export function useNowList(): NowItem[] {
  const asks = useAsks()
  const states = useAllConnectionStates()
  const minute = useNow(60_000)
  return useMemo(
    () => nowList([...states].map(([hostId, state]) => ({ hostId, harness: state.harness, sessions: state.sessions })), asks, minute),
    [states, asks, minute]
  )
}

/** The icon of a project on a host as a data: URL; null for its initials or while unknown. */
export function useProjectIcon(hostId: string, project: Project | null): string | null {
  const icons = useObservable(app.projectIcons.icons)
  const connected = useConnectionState(useConnection(hostId))?.status === 'connected'
  useEffect(() => {
    if (project && connected) app.projectIcons.want(hostId, project)
  }, [hostId, project, connected])
  return project ? (icons.get(ProjectIconCache.key(hostId, project)) ?? null) : null
}
