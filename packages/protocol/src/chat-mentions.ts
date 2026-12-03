// How a mention is written in a message, shared by the desktop (which draws chips), the daemon
// (which expands a person's mentions for the agent) and the harness tools (which hand agents the
// ready text). docs/specs/thread-and-project-mentions.md, docs/specs/workflows-in-chat.md.

/** A name or title as one word: whitespace, `%`, `@`, `#` and backticks percent-encoded. */
export function encodeMentionName(name: string): string {
  return name.replace(/[\s%@`#]/g, (c) => encodeURIComponent(c))
}

/** What a canonical mention can name (docs/specs/mention-sigils.md). */
export type MentionLinkKind =
  | 'skill'
  | 'mcp'
  | 'file'
  | 'folder'
  | 'thread'
  | 'project'
  | 'workflow'
  | 'run'
  | 'worktree'
  | 'branch'

export const MENTION_LINK_KINDS: readonly MentionLinkKind[] = ['skill', 'mcp', 'file', 'folder', 'thread', 'project', 'workflow', 'run', 'worktree', 'branch']

/** The sigil a kind is picked with in the composer. */
export function mentionSigil(kind: MentionLinkKind): '$' | '@' | '#' {
  if (kind === 'skill' || kind === 'mcp') return '$'
  if (kind === 'file' || kind === 'folder') return '@'
  return '#'
}

/** A ref in a link: percent-encoded, `/` kept so a path reads as one. */
export function encodeMentionRef(ref: string): string {
  return encodeURIComponent(ref).replace(/%2F/gi, '/').replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

function escapeLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim().replace(/[[\]\\]/g, (c) => `\\${c}`)
}

/** The canonical mention: `[label](zomfy://<kind>/<ref>)`, without the space after it. */
export function mentionLink(kind: MentionLinkKind, ref: string, label: string): string {
  return `[${escapeLabel(label) || ref}](zomfy://${kind}/${encodeMentionRef(ref)})`
}

export interface MentionLinkMatch {
  kind: MentionLinkKind
  /** Decoded. */
  ref: string
  /** Unescaped. */
  label: string
  from: number
  to: number
}

const LINK = /\[((?:\\.|[^\]\\\n])*)\]\(zomfy:\/\/([a-z]+)\/([^)\s]+)\)/g

/** Every canonical mention in a text, in order; ones that do not decode are left out. */
export function parseMentionLinks(text: string): MentionLinkMatch[] {
  const out: MentionLinkMatch[] = []
  for (const m of text.matchAll(LINK)) {
    const kind = m[2] as MentionLinkKind
    if (!MENTION_LINK_KINDS.includes(kind)) continue
    let ref: string
    try {
      ref = decodeURIComponent(m[3]!)
    } catch {
      continue
    }
    if (!ref.trim()) continue
    out.push({ kind, ref, label: m[1]!.replace(/\\(.)/g, '$1'), from: m.index, to: m.index + m[0].length })
  }
  return out
}

/** A workflow's mention, without the space after it. */
export function workflowMention(name: string, workflowId: string): string {
  return mentionLink('workflow', workflowId, name)
}

/** A workflow run's mention (named by its workflow), without the space after it. */
export function runMention(workflowName: string, runId: string): string {
  return mentionLink('run', runId, workflowName)
}

/** Appended to a chat's instructions: how an agent writes the mentions Zomfy draws as chips. Fixed text, so the prompt cache holds. */
export const MENTION_HINT = `Zomfy draws links of the form [label](zomfy://<kind>/<ref>) in your replies as chips the person can click. Kinds and refs: thread/<session id>, project/<project name>, workflow/<workflow id>, run/<run id> (a live card of the run: its steps and state, and Answer, Stop, Resume), worktree/<workspace id>, branch/<branch name>, file/<path from your folder>, folder/<path from your folder>, skill/<skill name>, mcp/<server name>. Percent-encode the ref except its slashes. The harness tools give the ready text in a \`mention\` field. Name a workflow run by its mention, never by a bare id: the person cannot see run ids. The person's messages use the same links: in them, # is a Zomfy thing, $ a skill or connector, @ a file or folder.`
