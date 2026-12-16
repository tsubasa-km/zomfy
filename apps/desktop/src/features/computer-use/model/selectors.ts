import { computerUseOn, type ChatComputerUse, type ComputerUseActivity, type ComputerUseHostStatus, type ComputerUseProjectMode } from '@zomfy/protocol'
import type { HostAddress } from '@/daemon/hosts'
import { listedProject } from '@/features/projects'
import { placeOfThread, projectOfThread, useThread, useThreadsWith, type ThreadRecord } from '@/features/threads'
import { allProjects, useStore } from '@/session-store'
import { shallowEqual } from '@/stores/external-store'
import { useComputerUseStatus } from './host-status-store'

// One chat's computer use as its chip shows it (docs/specs/computer-use.md, "Turning it on" and
// "What the person sees"), and the chats operating now, for the marks, the frame and Stop.

export interface ChatComputerUseView {
  hostId: HostAddress
  /** The project's mode; a chat of no project asks, as a project set to ask does. */
  mode: ComputerUseProjectMode
  /** The host can and allows it; false hides the chip. */
  hostReady: boolean
  host: ComputerUseHostStatus | null
  chat: ChatComputerUse
  /** The `computer` server is on for the chat. */
  on: boolean
  activity: ComputerUseActivity
}

export function useChatComputerUse(sessionId: string): ChatComputerUseView | null {
  const thread = useThread(sessionId)
  const hostId = thread ? placeOfThread(thread).hostId : null
  const ref = thread ? projectOfThread(thread) : null
  // A string, so the selection stays the same while nothing changed.
  const projectMode = useStore((s) => listedProject(ref, allProjects(s.hosts))?.computerUse ?? null)
  const status = useComputerUseStatus(hostId)
  if (!thread || !hostId) return null
  const host = status && status !== 'offline' ? status : null
  const mode: ComputerUseProjectMode = ref ? (projectMode ?? 'off') : 'ask'
  const chat = thread.computerUse ?? {}
  return {
    hostId,
    mode,
    hostReady: !!host && host.unavailable === null && host.allowed,
    host,
    chat,
    on: computerUseOn(host, projectMode, chat, ref !== null),
    activity: chat.activity ?? 'idle'
  }
}

export interface OperatingThread {
  id: string
  title: string
  hostId: HostAddress
  activity: Exclude<ComputerUseActivity, 'idle'>
  target: ChatComputerUse['target']
  /** It may act in any window: there is no one target. */
  wholeScreen: boolean
}

function operating(threads: readonly ThreadRecord[]): OperatingThread[] {
  return threads.flatMap((thread) => {
    const activity = thread.computerUse?.activity
    if (!activity || activity === 'idle') return []
    return [{ id: thread.id, title: thread.title, hostId: placeOfThread(thread).hostId, activity, target: thread.computerUse?.target ?? null, wholeScreen: thread.computerUse?.wholeScreen === true }]
  })
}

function sameOperating(a: OperatingThread[], b: OperatingThread[]): boolean {
  return a.length === b.length && a.every((x, i) => shallowEqual(x, b[i]))
}

/** The chats with a driver call running or a card waiting, on every host. */
export function useOperatingThreads(): OperatingThread[] {
  return useThreadsWith((threads) => operating(threads), sameOperating)
}

export { operating as operatingThreads }
