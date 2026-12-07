// What a thread asks of its own host, by thread id: the host is the thread's (placeOfThread), found
// here, so callers never read it (rule TP1; docs/refactor/plan/thread-place.md, D6). The optimistic
// writes and failure notices that go with each request stay with the callers.

import { HARNESS_METHODS, type ChatAgentId, type ChatPermissionMode, type SessionOptions, type TurnResumeKind } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { getThread, placeOfThread, threadOfInfo, type ThreadRecord } from '../model'

function hostOf(sessionId: string): string {
  const thread = getThread(sessionId)
  if (!thread) throw new Error(`Unknown thread ${sessionId}`)
  return placeOfThread(thread).hostId
}

export async function requestThreadOptions(sessionId: string, options: Partial<SessionOptions>): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionSetOptions, { sessionId, options }, hostOf(sessionId))
}

export async function requestAgentOption(sessionId: string, optionId: string, value: string): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionSetAgentOption, { sessionId, optionId, value }, hostOf(sessionId))
}

/** `permissionMode`: the mode a Claude agent starts in. */
export async function requestThreadAgent(sessionId: string, agent: ChatAgentId, permissionMode?: ChatPermissionMode): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionSetAgent, { sessionId, agent, ...(permissionMode ? { permissionMode } : {}) }, hostOf(sessionId))
}

export async function requestRename(sessionId: string, title: string): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionRename, { sessionId, title }, hostOf(sessionId))
}

export async function requestArchived(sessionId: string, archived: boolean): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionSetArchived, { sessionId, archived }, hostOf(sessionId))
}

export async function requestPinned(sessionId: string, pinned: boolean): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionSetPinned, { sessionId, pinned }, hostOf(sessionId))
}

/** The person was shown the thread since its turn was handed back. */
export async function requestMarkSeen(sessionId: string): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionMarkSeen, { sessionId }, hostOf(sessionId))
}

/** Drops the prompt `messageId` and what came after; resolves to the prompt's words. */
export async function requestRewind(sessionId: string, messageId: string): Promise<string> {
  return (await harnessRequest(HARNESS_METHODS.sessionRewind, { sessionId, messageId }, hostOf(sessionId))).text
}

export async function requestResumeTurn(sessionId: string, kind: Exclude<TurnResumeKind, 'auto'>): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionResumeTurn, { sessionId, kind }, hostOf(sessionId))
}

export async function requestAutoResume(sessionId: string, enabled: boolean, resetsAt: number | null): Promise<void> {
  await harnessRequest(HARNESS_METHODS.sessionSetAutoResume, { sessionId, enabled, resetsAt }, hostOf(sessionId))
}

/** A copy of the thread on its host, ending with `fromMessageId`'s exchange when given. */
export async function requestFork(sessionId: string, fromMessageId?: string): Promise<ThreadRecord | null> {
  const hostId = hostOf(sessionId)
  return threadOfInfo(hostId, await harnessRequest(HARNESS_METHODS.sessionFork, { sessionId, ...(fromMessageId ? { fromMessageId } : {}) }, hostId))
}

/** A side chat beside the thread, in its folder, given `contextMessages` of its recent conversation. */
export async function requestSideChat(sessionId: string, agent: ChatAgentId, contextMessages: number): Promise<ThreadRecord | null> {
  const hostId = hostOf(sessionId)
  const info = await harnessRequest(HARNESS_METHODS.sideChatCreate, { sessionId, contextMessages, ...(agent !== 'claude' ? { agent } : {}) }, hostId)
  return threadOfInfo(hostId, info)
}
