import { SIDE_CHAT_DEFAULT_CONTEXT_MESSAGES, type ChatAgentId } from '@zomfy/protocol'
import { closeSession } from '@/app/thread-actions'
import { appendToDraft, requestComposerFocus } from '@/chat-actions'
import { getState, selectTab, showNewChat } from '@/session-store'
import { setRightSidebar } from '@/app/right-sidebar'
import { addThread, getThreads, isThreadInFolder, placeOfThread, requestSideChat, type ThreadRecord } from '@/features/threads'

/** The workspace's side chat: the newest one, as starting another closes the previous. */
export function sideChatOf(sessions: ThreadRecord[], workspaceId: string): ThreadRecord | null {
  return sessions.findLast((s) => isThreadInFolder(s, workspaceId) && s.sideOf) ?? null
}

/** The chat a side chat sits beside: the workspace's active chat tab, else its newest chat. */
export function mainChatOf(
  sessions: ThreadRecord[],
  activeTabByWorkspace: Record<string, string>,
  workspaceId: string
): ThreadRecord | null {
  const chats = sessions.filter((s) => isThreadInFolder(s, workspaceId) && !s.sideOf)
  return chats.find((s) => s.id === activeTabByWorkspace[workspaceId]) ?? chats.at(-1) ?? null
}

/** Opens a fresh side chat beside `main`; the previous side chat of that workspace is closed. */
export async function startSideChat(main: ThreadRecord, agent: ChatAgentId, contextMessages: number): Promise<void> {
  const { folderId } = placeOfThread(main)
  const previous = sideChatOf(getThreads(), folderId)
  const record = await requestSideChat(main.id, agent, contextMessages)
  // The host's broadcast may have brought it (and its replay) in already; re-adding would wipe that.
  if (record && !getThreads().some((s) => s.id === record.id)) {
    // showNewChat makes it the workspace's active tab; a side chat has none, so the old one returns.
    const activeTab = getState().activeSessionByWorkspace[folderId]
    addThread(record, false)
    showNewChat(record, folderId)
    if (activeTab) selectTab(folderId, activeTab)
  }
  if (previous) closeSession(previous.id)
}

/** Puts side-chat text into the main chat's composer and brings that chat forward; nothing is sent. */
export function sendToMainChat(main: ThreadRecord, text: string): void {
  appendToDraft(main.id, text.trim())
  selectTab(placeOfThread(main).folderId, main.id)
}

/**
 * Puts `quote` in the composer of the side chat beside `main`, starting one (Claude, with recent
 * context) when that chat has none, and shows it; the user writes the question and sends.
 */
export async function askInSideChat(main: ThreadRecord, quote: string): Promise<void> {
  setRightSidebar({ open: true, tab: 'side-chat' })
  const { folderId } = placeOfThread(main)
  const existing = sideChatOf(getThreads(), folderId)
  if (existing?.sideOf !== main.id) await startSideChat(main, 'claude', SIDE_CHAT_DEFAULT_CONTEXT_MESSAGES)
  const side = sideChatOf(getThreads(), folderId)
  if (!side) return
  appendToDraft(side.id, quote)
  requestComposerFocus(side.id)
}
