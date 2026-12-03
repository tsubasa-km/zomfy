import { runMention, workflowMention } from '@zomfy/protocol'
import { t } from '@/i18n/i18n'
// Mentions in a message: `@path` for a workspace file (the composer's @ menu), `@…/attachments/…`
// for a snapshot of a terminal or another chat saved on the chat's host, and `@mcp:<server>` for one
// of the chat's MCP servers (the daemon tells the agent to use it). All travel as text; the
// composer and the transcript draw them as chips that lead back to what they name.

export type ChatMentionKind = 'file' | 'terminal' | 'chat' | 'mcp' | 'project' | 'thread' | 'workflow' | 'run'

export interface ChatMention {
  kind: ChatMentionKind
  from: number
  to: number
  /** The workspace-relative file, the snapshot's path on the daemon host, the MCP server's or the project's name, or the thread's title. */
  path: string
  label: string
  /** The terminal or chat a snapshot came from, the mentioned thread, workflow or workflow run. */
  sourceId?: string
}

/** `@<dir>/attachments/<chat>/<kind>/<source>/<14-digit time>-<title, spaces as _>.txt` */
const ATTACHMENT = /@(\S*?[\\/]attachments[\\/][\w-]+[\\/](terminal|chat)[\\/]([\w.-]+)[\\/]\d{14}-(\S+?)\.txt)(?=\s|$)/g
/** A completed `@path` (whitespace after it, or the end of a sent message), never an email's `@`. */
const FILE = /(?<=^|\s)@([^\s@`]+)(?=\s)/g
const FILE_AT_END = /(?<=^|\s)@([^\s@`]+)(?=\s|$)/g
/** `@mcp:<server>`, whitespace, `%`, `@` and backticks in the name percent-encoded; complete as a file's is. */
const MCP = /(?<=^|\s)@mcp:([^\s@`]+)(?=\s)/g
const MCP_AT_END = /(?<=^|\s)@mcp:([^\s@`]+)(?=\s|$)/g
const MCP_PREFIX = '@mcp:'
/**
 * `@project:<name>` and `@thread:<title>#<session id>`, chips dropped from the sidebar
 * (docs/specs/thread-and-project-mentions.md); whitespace, `%`, `@`, `#` and backticks percent-encoded.
 */
const PROJECT = /(?<=^|\s)@project:([^\s@`#]+)(?=\s)/g
const PROJECT_AT_END = /(?<=^|\s)@project:([^\s@`#]+)(?=\s|$)/g
const THREAD = /(?<=^|\s)@thread:([^\s@`#]+)#([\w-]+)(?=\s)/g
const THREAD_AT_END = /(?<=^|\s)@thread:([^\s@`#]+)#([\w-]+)(?=\s|$)/g
/** `@workflow:<name>#<id>`, `@run:<workflow name>#<id>` and `@file:<path>` (docs/specs/workflows-in-chat.md). */
const WORKFLOW = /(?<=^|\s)@(workflow|run):([^\s@`#]+)#([\w-]+)(?=\s)/g
const WORKFLOW_AT_END = /(?<=^|\s)@(workflow|run):([^\s@`#]+)#([\w-]+)(?=\s|$)/g
const PREFIXED_FILE = /(?<=^|\s)@file:([^\s@`]+)(?=\s)/g
const PREFIXED_FILE_AT_END = /(?<=^|\s)@file:([^\s@`]+)(?=\s|$)/g

const encodeName = (name: string) => name.replace(/[\s%@`#]/g, (c) => encodeURIComponent(c))

/** The text a project's chip is written as, with a space after it. */
export function projectMentionText(name: string): string {
  return `@project:${encodeName(name)} `
}

/** The text a thread's chip is written as, with a space after it. */
export function threadMentionText(title: string, sessionId: string): string {
  return `@thread:${encodeName(title)}#${sessionId} `
}

/** The server a mention's text names, or null when it is not valid percent-encoding. */
export function decodeMcpServer(encoded: string): string | null {
  try {
    const name = decodeURIComponent(encoded)
    return name.trim() ? name : null
  } catch {
    return null
  }
}

/** The text an MCP server's chip is written as, with a space after it. */
export function mcpMentionText(server: string): string {
  return `${MCP_PREFIX}${server.replace(/[\s%@`]/g,(c) => encodeURIComponent(c))} `
}

/** The text a workflow's chip is written as, with a space after it. */
export function workflowMentionText(name: string, workflowId: string): string {
  return `${workflowMention(name, workflowId)} `
}

/** The text a workflow run's chip is written as, with a space after it. */
export function runMentionText(workflowName: string, runId: string): string {
  return `${runMention(workflowName, runId)} `
}

/**
 * `sent`: the text is a sent message, so a mention may end it (a draft's last word may still be typed).
 * `agent`: an agent wrote it, so only mentions with a prefix count; a bare `@word` may be a package or an address.
 */
export function parseChatMentions(text: string, { sent = false, agent = false }: { sent?: boolean; agent?: boolean } = {}): ChatMention[] {
  const mentions: ChatMention[] = [...text.matchAll(ATTACHMENT)].map((m) => ({
    kind: m[2] === 'chat' ? 'chat' : 'terminal',
    from: m.index,
    to: m.index + m[0].length,
    path: m[1]!,
    label: m[4]!.replaceAll('_', ' '),
    sourceId: m[3]!
  }))
  for (const m of text.matchAll(sent ? MCP_AT_END : MCP)) {
    const server = decodeMcpServer(m[1]!)
    if (!server || mentions.some((a) => m.index >= a.from && m.index < a.to)) continue
    mentions.push({ kind: 'mcp', from: m.index, to: m.index + m[0].length, path: server, label: server })
  }
  for (const m of text.matchAll(sent ? PROJECT_AT_END : PROJECT)) {
    const name = decodeMcpServer(m[1]!)
    if (!name || mentions.some((a) => m.index >= a.from && m.index < a.to)) continue
    mentions.push({ kind: 'project', from: m.index, to: m.index + m[0].length, path: name, label: name })
  }
  for (const m of text.matchAll(sent ? THREAD_AT_END : THREAD)) {
    const title = decodeMcpServer(m[1]!)
    if (!title || mentions.some((a) => m.index >= a.from && m.index < a.to)) continue
    mentions.push({ kind: 'thread', from: m.index, to: m.index + m[0].length, path: title, label: title, sourceId: m[2]! })
  }
  for (const m of text.matchAll(sent ? WORKFLOW_AT_END : WORKFLOW)) {
    const name = decodeMcpServer(m[2]!)
    if (!name || mentions.some((a) => m.index >= a.from && m.index < a.to)) continue
    const kind = m[1] === 'run' ? 'run' : 'workflow'
    mentions.push({ kind, from: m.index, to: m.index + m[0].length, path: name, label: name, sourceId: m[3]! })
  }
  for (const m of text.matchAll(sent ? PREFIXED_FILE_AT_END : PREFIXED_FILE)) {
    const path = decodeMcpServer(m[1]!)
    if (!path || mentions.some((a) => m.index >= a.from && m.index < a.to)) continue
    mentions.push({ kind: 'file', from: m.index, to: m.index + m[0].length, path, label: path.split('/').at(-1) || path })
  }
  if (agent) return mentions.sort((a, b) => a.from - b.from)
  for (const m of text.matchAll(sent ? FILE_AT_END : FILE)) {
    if (mentions.some((a) => m.index >= a.from && m.index < a.to)) continue
    const path = m[1]!
    mentions.push({ kind: 'file', from: m.index, to: m.index + m[0].length, path, label: path.split('/').at(-1) || path })
  }
  return mentions.sort((a, b) => a.from - b.from)
}

export function mentionText(path: string): string {
  return `@${path.replaceAll('\\', '/')} `
}

// lucide icons (file, square-terminal, message-square, plug, folder, messages-square) for chips drawn outside React.
const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
export const MENTION_ICON_SVG: Record<ChatMentionKind, string> = {
  file: svg('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>'),
  terminal: svg('<path d="m7 11 2-2-2-2"/><path d="M11 13h4"/><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/>'),
  chat: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  mcp: svg('<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>'),
  project: svg('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
  thread: svg('<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>'),
  workflow: svg('<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/>'),
  run: svg('<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>')
}

export const MENTION_TITLE: Record<ChatMentionKind, string> = {
  file: t('File in this workspace'),
  terminal: t('Terminal snapshot'),
  chat: t('Thread transcript snapshot'),
  mcp: t('MCP server'),
  project: t('Project'),
  thread: t('Thread'),
  workflow: t('Workflow'),
  run: t('Workflow run')
}
