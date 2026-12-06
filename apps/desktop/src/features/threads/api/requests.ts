// The threads feature's requests to their hosts (plan step L16, decision D8): what a thread asks of its
// daemon, and the writes to the thread itself that go with it. Reactions across features (a status
// change reported, the front tab moving, terminals closing with a thread) are app/thread-actions'.

import { HARNESS_METHODS, type ChatAgentId, type HarnessRequests } from '@zomfy/protocol'
import { cancelSession, harnessRequest } from '@/daemon-connection'
import { settlePermission } from '@/daemon/window-requests'
import { findWorkspace, showNewChat } from '@/session-store'
import { LOCAL_HOST } from '@/daemon/hosts'
import { getSetting } from '@/stores/settings-store'
import { showChat } from '@/features/layout'
import { EXPIRED_APPROVAL } from '@/lib/expired-approval'
import { addThread, getThread, getThreads, getTranscript, updateTranscript } from '../model'

/** Tells the thread's host to close it; the window has already let it go. */
export function requestCloseThread(sessionId: string, hostId: string): void {
  void harnessRequest(HARNESS_METHODS.sessionClose, { sessionId }, hostId).catch(() => undefined)
}

/**
 * Answers an approval card. False when the request is not held by this window (another window ran the
 * turn). `answers` are the person's replies to an agent's questions (AskUserQuestion), keyed by question.
 */
export function answerPermission(requestId: string, optionId: string | null, answers?: Record<string, string>): boolean {
  if (settlePermission(requestId, optionId, answers)) return true
  // A card this window drew whose ask is gone (a reloaded module): nobody waits on it any more.
  for (const s of getThreads()) {
    if (!getTranscript(s.id).some((i) => i.kind === 'permission' && i.requestId === requestId && i.chosen === null)) continue
    updateTranscript(s.id, (items) => items.map((i) => (i.kind === 'permission' && i.requestId === requestId ? { ...i, chosen: EXPIRED_APPROVAL } : i)))
  }
  return false
}

/** Stops the thread's running turn; the host records it (a "Stopped" row that offers Continue). */
export function cancelTurn(sessionId: string): void {
  const session = getThread(sessionId)
  if (session) cancelSession(session.hostId, sessionId)
}

/**
 * Opens a new chat tab (Claude unless `agent` says otherwise) and makes it the workspace's active tab.
 * `hostId` is for a workspace this window may not have heard about yet; `focus: false` leaves the
 * visible tab alone (a manager starting agents in the background). `permissionMode` is the mode a
 * Claude chat starts in when the person picked one for it; otherwise their default.
 */
export async function createSession(
  workspaceId: string,
  agent?: ChatAgentId,
  /** `parentId`: the chat that started this one, which the sidebar folds it under. */
  /** `connectors`: MCP servers for this chat alone (docs/specs/relay-settings.md); Claude only. */
  extra: Omit<HarnessRequests[typeof HARNESS_METHODS.sessionCreate]['params'], 'folderId' | 'agent'> & { hostId?: string; focus?: boolean } = {}
): Promise<string> {
  const hostId = extra.hostId ?? findWorkspace(workspaceId)?.hostId ?? LOCAL_HOST
  const params = {
    folderId: workspaceId,
    ...(extra.connectors?.length && (!agent || agent === 'claude') ? { connectors: extra.connectors } : {}),
    ...(agent && agent !== 'claude' ? { agent } : {}),
    ...(extra.role ? { role: extra.role } : {}),
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
    ...(extra.threadOptions ? { threadOptions: extra.threadOptions } : {}),
    // Every agent starts in the person's mode (codex-and-acp-parity.md).
    permissionMode: extra.permissionMode ?? getSetting('defaultPermissionMode')
  }
  const info = await harnessRequest(HARNESS_METHODS.sessionCreate, params, hostId)
  const record = { ...info, hostId, folderId: workspaceId }
  addThread(record, true)
  // A thread started in front gets its tab; a side chat has none.
  if ((extra.focus ?? true) && !record.sideOf) showChat(info.id)
  showNewChat(record, workspaceId, extra.focus ?? true)
  return info.id
}

// Dev-only: scripts/smoke-ui.sh opens a chat through window.__harness (daemon-connection).
if (import.meta.env.DEV) {
  const hook = (window as { __harness?: object }).__harness
  Object.assign(window, { __harness: { ...hook, createSession } })
}
