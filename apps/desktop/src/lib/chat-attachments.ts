import { HARNESS_METHODS, type ChatAttachmentKind } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { requestComposerFocus } from '@/chat-actions'
import { patchChatSession } from '@/stores/chat-store'
import {
  allProjects,
  allFolders,
  getState,
  openEditorTab,
  selectTab,
  selectTerminal
} from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { selectFolder } from '@/app/thread-navigation'
import { getThread, getThreads, getTranscript, ensureSessionLoaded, isThreadInFolder, placeOfThread, type ThreadRecord, type ThreadItem } from '@/features/threads'
import { fileMentionText, mentionText, projectMentionText, threadMentionText, type ChatMention } from '@/lib/chat-mentions'
import { projectLabel } from '@/components/sidebar/folder-visibility'
import { replyForAgents } from '@/lib/reply-text'
import { terminalScreenText } from '@/lib/terminal-screen-text'
import { flashWhenShown } from '@/lib/flash-element'
import { fromChatFolder } from '@/lib/link-targets'
import { requestDrawer } from '@/stores/drawer-request-store'
import { toast } from 'sonner'
import { t } from '@/i18n/i18n'
import { openWorkflowMention } from '@/lib/workflow-home'
import { setSkillsPageOpen } from '@/stores/app-overlay-store'

/** Adds a mention to the draft after a space (not a new line), and puts the caret in the composer. */
export function insertMention(chatId: string, mention: string): void {
  patchChatSession(chatId, (c) => ({
    draft: !c.draft || /\s$/.test(c.draft) ? `${c.draft}${mention}` : `${c.draft} ${mention}`
  }))
  requestComposerFocus(chatId)
}

/** `@path` of a file in the chat's workspace, read by the agent like any @ mention. */
export function mentionFile(chat: ThreadRecord, path: string): void {
  insertMention(chat.id, fileMentionText(path))
}

/**
 * `@project:` for a project card dropped on the composer (docs/specs/thread-and-project-mentions.md):
 * the name its copy on the chat's host goes by there, so the daemon finds its folder.
 */
export function mentionProject(chat: ThreadRecord, members: { hostId: HostAddress; projectId: string }[]): void {
  const projects = allProjects()
  const found = members.map((m) => projects.find((p) => p.hostId === m.hostId && p.id === m.projectId))
  const here = found.find((p) => p?.hostId === placeOfThread(chat).hostId)
  const name = here ? (here.displayName ?? here.name) : found[0] ? projectLabel(found[0]) : null
  if (name) insertMention(chat.id, projectMentionText(name))
}

/** `@thread:` for a thread row dropped on the composer; a thread is not mentioned in itself. */
export function mentionThread(chat: ThreadRecord, sessionId: string): void {
  const thread = getThread(sessionId)
  if (!thread || thread.id === chat.id) return
  insertMention(chat.id, threadMentionText(thread.title, thread.id))
}

async function saveAttachment(chat: ThreadRecord, kind: ChatAttachmentKind, sourceId: string, title: string, text: string) {
  const { path } = await harnessRequest(
    HARNESS_METHODS.chatAttachmentSave,
    { sessionId: chat.id, kind, sourceId, title, text },
    placeOfThread(chat).hostId
  )
  insertMention(chat.id, mentionText(path))
}

/** A snapshot of the terminal's screen (on any host), saved on the chat's host and mentioned. */
export async function attachTerminal(chat: ThreadRecord, terminalId: string): Promise<void> {
  const terminal = getState().terminals.find((t) => t.id === terminalId)
  if (!terminal) return
  await saveAttachment(chat, 'terminal', terminalId, terminal.customTitle || terminal.title, await terminalScreenText(terminalId))
}

/** A snapshot of another chat's transcript (on any host), saved on the chat's host and mentioned. */
export async function attachChat(chat: ThreadRecord, sourceId: string): Promise<void> {
  if (sourceId === chat.id) return
  await ensureSessionLoaded(sourceId)
  const source = getThread(sourceId)
  if (!source) return
  await saveAttachment(chat, 'chat', sourceId, source.title, transcriptText(source))
}

/** Prompts, replies and tool calls, as a reader skimming the chat would want them. */
function transcriptText(session: ThreadRecord): string {
  const lines = [`# ${session.title}`, '']
  const items = getTranscript(session.id) as ThreadItem[]
  for (const [index, item] of items.entries()) {
    if (item.kind === 'user' && item.text) lines.push('## User', item.text, '')
    else if (item.kind === 'agent' && item.text) lines.push('## Assistant', replyForAgents(items, index), '')
    else if (item.kind === 'tool') lines.push(`- tool: ${item.title} (${item.status})`)
  }
  return lines.join('\n')
}

/** Shows what a mention names (the file, the chat, or the terminal) and briefly outlines it there. */
export function openChatMention(mention: Pick<ChatMention, 'kind' | 'path' | 'sourceId'>, folderId: string | null, folder: string | null = null): void {
  const state = getState()
  const threads = getThreads()
  const id = CSS.escape(mention.sourceId ?? '')
  if (mention.kind === 'mcp') {
    // The chat's servers and their state are in its Session panel.
    if (folderId) requestDrawer(folderId, 'panel:agent', 'show')
    return
  }
  if (mention.kind === 'skill') {
    setSkillsPageOpen(true)
    return
  }
  if (mention.kind === 'worktree' || mention.kind === 'branch') {
    // The worktree itself, or the one of the chat's project that has the branch checked out.
    const chatFolder = allFolders(state).find((w) => w.id === folderId)
    const tree =
      mention.kind === 'worktree'
        ? allFolders(state).find((w) => w.id === mention.sourceId)
        : allFolders(state).find((w) => w.branch === mention.path && w.projectId === chatFolder?.projectId && w.hostId === chatFolder?.hostId)
    if (tree) selectFolder(tree.id)
    else toast.info(mention.kind === 'worktree' ? t('That worktree is gone.') : t('No worktree has that branch checked out.'))
    return
  }
  if (mention.kind === 'workflow' || mention.kind === 'run') {
    openWorkflowMention(mention, folderId)
    return
  }
  if (mention.kind === 'project') {
    // The project's main checkout, as a click on its card shows it: on the chat's host first.
    const chat = folderId ? threads.find((s) => isThreadInFolder(s, folderId)) : undefined
    const named = allProjects(state.hosts).filter((p) => (p.displayName ?? p.name) === mention.path || projectLabel(p) === mention.path)
    const project = named.find((p) => chat && p.hostId === placeOfThread(chat).hostId) ?? named[0]
    const primary = project && allFolders(state).find((w) => w.hostId === project.hostId && w.projectId === project.id && w.isPrimary)
    if (primary) selectFolder(primary.id)
    else toast.info(t('That project is not set up on this host.'))
    return
  }
  if (mention.kind === 'thread' || mention.kind === 'chat') {
    const session = threads.find((s) => s.id === mention.sourceId)
    if (!session) {
      toast.info(mention.kind === 'thread' ? t('That thread is gone.') : t('That thread is closed. The message still carries its snapshot.'))
      return
    }
    selectTab(placeOfThread(session).folderId, session.id)
    flashWhenShown(`[data-chat-session-id="${id}"]`)
    return
  }
  if (mention.kind === 'folder') {
    // Folders open no tab; the workspace's Explorer shows them.
    if (folderId) requestDrawer(folderId, 'panel:explorer', 'show')
    return
  }
  if (mention.kind === 'file') {
    if (!folderId) return
    // Mentions are written as the chat's agent reads them, from the chat's own folder.
    const path = fromChatFolder(mention.path, folder)
    openEditorTab({ folderId: folderId, kind: 'file', path, staged: false })
    const tab = getState().editorTabs.find((t) => t.folderId === folderId && t.kind === 'file' && t.path === path)
    if (tab) flashWhenShown(`[data-editor-tab="${CSS.escape(tab.id)}"]`)
    return
  }
  const terminal = state.terminals.find((t) => t.id === mention.sourceId)
  if (!terminal) {
    toast.info(t('That terminal is closed. The message still carries its snapshot.'))
    return
  }
  if (!terminal.inline) {
    selectTerminal(terminal.id)
    // The xterm host; its parent is the whole terminal view.
    flashWhenShown(`[data-terminal-id="${id}"]`, { pick: (el) => el.parentElement })
    return
  }
  // A Run's terminal: bring its chat forward, then its code block into view (the outline waits for the scroll).
  const chat = threads.find((s) => s.id === terminal.inline?.sessionId)
  if (chat) selectTab(placeOfThread(chat).folderId, chat.id)
  let scrolled = false
  flashWhenShown(`[data-native-chat-inline-terminal="${id}"]`, {
    afterMs: 400,
    pick: (el) => {
      if (!scrolled) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      scrolled = true
      return el
    }
  })
}
