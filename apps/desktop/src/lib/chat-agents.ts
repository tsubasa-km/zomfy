import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { HARNESS_METHODS, type ChatAgentId, type ChatAgentInfo } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { allFolders, getState } from '@/session-store'
import { type HostAddress, LOCAL_HOST } from '@/daemon/hosts'
import type { ThreadRecord } from '@/features/threads'

// The chat agents each daemon host can run, and why the others can't. Asked of that host, as the
// terminal's agent detection is (detected-agents.ts).

export type ChatAgentsState =
  | { kind: 'loading'; agents: ChatAgentInfo[] }
  | { kind: 'ready'; agents: ChatAgentInfo[] }
  | { kind: 'failed'; agents: ChatAgentInfo[]; reason: string }

const EMPTY: ChatAgentsState = { kind: 'loading', agents: [] }
const byHost = new Map<HostAddress, ChatAgentsState>()
const inFlight = new Map<HostAddress, Promise<void>>()
const listeners = new Set<() => void>()

/** Bumped on every change, so a hook over several hosts sees one. */
let version = 0

function set(hostId: HostAddress, state: ChatAgentsState): void {
  byHost.set(hostId, state)
  version++
  for (const listener of listeners) listener()
}

export function loadChatAgents(hostId: HostAddress, refresh = false): Promise<void> {
  const running = inFlight.get(hostId)
  if (running && !refresh) return running
  const previous = byHost.get(hostId)?.agents ?? []
  set(hostId, { kind: 'loading', agents: previous })
  const request = harnessRequest(HARNESS_METHODS.chatAgentsList, refresh ? { refresh } : {}, hostId)
    .then(
      (agents) => set(hostId, { kind: 'ready', agents }),
      (error: unknown) =>
        set(hostId, { kind: 'failed', agents: previous, reason: error instanceof Error ? error.message : String(error) })
    )
    .finally(() => inFlight.delete(hostId))
  inFlight.set(hostId, request)
  return request
}

export function setChatAgents(hostId: HostAddress, agents: ChatAgentInfo[]): void {
  set(hostId, { kind: 'ready', agents })
}

export function useChatAgents(hostId: HostAddress): ChatAgentsState {
  const state = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => byHost.get(hostId) ?? EMPTY
  )
  useEffect(() => {
    if (!byHost.has(hostId) || byHost.get(hostId)?.kind === 'failed') void loadChatAgents(hostId)
  }, [hostId])
  return state
}

/** useChatAgents for several hosts at once (the floating panel's `+` offers each connected host's agents). */
export function useChatAgentsOfHosts(hostIds: readonly HostAddress[]): ReadonlyMap<HostAddress, ChatAgentsState> {
  const seen = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => version
  )
  const key = hostIds.join('\n')
  useEffect(() => {
    for (const hostId of key.split('\n').filter(Boolean)) if (!byHost.has(hostId) || byHost.get(hostId)?.kind === 'failed') void loadChatAgents(hostId)
  }, [key])
  return useMemo(
    () => new Map(key.split('\n').filter(Boolean).map((hostId) => [hostId, byHost.get(hostId) ?? EMPTY])),
    // `seen` changes with every host's agents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, seen]
  )
}

export function folderHostId(folderId: string): HostAddress {
  return allFolders(getState()).find((w) => w.id === folderId)?.hostId ?? LOCAL_HOST
}

/** The agent a session runs. */
export function sessionAgent(session: Pick<ThreadRecord, 'agent'>): ChatAgentId {
  return session.agent
}

export function isExternalAgentSession(session: Pick<ThreadRecord, 'agent'>): boolean {
  return sessionAgent(session) !== 'claude'
}
