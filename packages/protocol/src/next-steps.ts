import { readNextStepsYaml, type NextStepsEntry } from './next-steps-yaml'

// The Next steps card (docs/specs/next-steps-card.md): the agent ends its reply with a fenced
// `next-steps` block, and everything that shows or uses a reply's text takes it out here.

/** A command a person's action asks them to run, shown with the transcript's Run and copy. */
export interface NextStepCommand {
  /** The code fence language it is shown and run as: `powershell`, `bash`, `cmd`…; `powershell` when the agent left it out. */
  shell: string
  code: string
}

/** What the person should do next. */
export interface PersonAction {
  text: string
  command?: NextStepCommand
}

export interface NextStepsQuestion {
  text: string
  /** Up to four answers; pressing one sends it as the next prompt. */
  options: string[]
}

export interface NextSteps {
  you: PersonAction[]
  /** The agent's own next steps. */
  agent: string[]
  ask?: NextStepsQuestion
}

/** A reply without its next-steps block, and the block; null when it has none that can be read. */
export interface SplitReply {
  text: string
  nextSteps: NextSteps | null
}

const TAG = 'next-steps'
const MAX_BLOCK_CHARS = 16_000
const MAX_OPTIONS = 4

/** Appended to a chat's instructions; in every turn's context, so short. */
export const NEXT_STEPS_HINT = `End a turn in which you worked (changed files, ran commands, investigated) with this block, the last thing in your reply; Zomfy shows it as a card. Every key is optional; with nothing to come, leave the block out.

\`\`\`next-steps
you:
  - Try the export in Settings
  - text: Install the fix
    run: winget upgrade Zomfy
agent:
  - Watch CI
ask: Ship it on Friday?
options: [Ship it, Wait]
\`\`\`

you: what the person should do next (run: a command they can run with one click, PowerShell unless you add shell: bash; several lines after |). agent: what you will do next. ask: only a decision they must make first, its 2-4 options shown as buttons. Your complete answer comes before the block, in the reply and not only in your thinking, which the person does not see; don't repeat the next steps in it.`

interface Block {
  /** Where its opening fence's line starts in the reply. */
  start: number
  body: string
}

/**
 * The next-steps block at the reply's very end, its fence closed or not; null when there is none.
 * Walks Markdown's fences, so a block inside another fence is not one.
 */
function blockAtEnd(reply: string): Block | null {
  if (!reply.toLowerCase().includes(TAG)) return null
  let open: { mark: string; block: boolean; start: number; bodyStart: number } | null = null
  let found: Block | null = null
  for (let at = 0; at <= reply.length; ) {
    const newline = reply.indexOf('\n', at)
    const end = newline < 0 ? reply.length : newline
    const line = reply.slice(at, end).replace(/\r$/, '')
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (open) {
      const closes = fence && fence[1]![0] === open.mark[0] && fence[1]!.length >= open.mark.length && !fence[2]!.trim()
      if (closes) {
        if (open.block) found = { start: open.start, body: reply.slice(open.bodyStart, at) }
        open = null
      }
    } else if (line.trim()) {
      // More of the reply after a block: it was not the end.
      found = null
      if (fence && !(fence[1]![0] === '`' && fence[2]!.includes('`'))) {
        const tag = fence[2]!.trim().split(/\s/)[0]!.toLowerCase()
        open = { mark: fence[1]!, block: tag === TAG, start: at, bodyStart: Math.min(end + 1, reply.length) }
      }
    }
    at = end + 1
  }
  if (open) return open.block ? { start: open.start, body: reply.slice(open.bodyStart) } : null
  return found
}

/** The reply without the block it ends with, and that block read (null when empty); null when it ends with none that can be read. */
function readBlockAtEnd(reply: string): SplitReply | null {
  const block = blockAtEnd(reply)
  if (!block || block.body.length > MAX_BLOCK_CHARS) return null
  try {
    const nextSteps = readNextSteps(block.body)
    const empty = nextSteps.you.length === 0 && nextSteps.agent.length === 0 && !nextSteps.ask
    return { text: reply.slice(0, block.start).trimEnd(), nextSteps: empty ? null : nextSteps }
  } catch {
    return null
  }
}

/** A finished reply: what it says, and the next steps it ends with. A block that cannot be read stays in the text. */
export function splitNextSteps(reply: string): SplitReply {
  return readBlockAtEnd(reply) ?? { text: reply, nextSteps: null }
}

/** A finished turn's replies without their blocks, and the turn's card. */
export interface SplitTurn {
  /** Each reply's text, in order, without the block it ends with. */
  texts: string[]
  /** From the latest reply that ends with a block that can be read; null when there is none or that block is empty. */
  nextSteps: NextSteps | null
}

/**
 * A finished turn, given as its replies in order: the last block written is the card, and every
 * block that ends a reply leaves its text, the earlier ones superseded (docs/specs/next-steps-card.md).
 */
export function splitTurnReplies(replies: readonly string[]): SplitTurn {
  let nextSteps: NextSteps | null = null
  const texts = replies.map((reply) => {
    const read = readBlockAtEnd(reply)
    if (!read) return reply
    nextSteps = read.nextSteps
    return read.text
  })
  return { texts, nextSteps }
}

/** A running turn's replies, each without the block it ends with; the last may still be streaming. The card waits for the turn's end. */
export function hideTurnNextSteps(replies: readonly string[]): string[] {
  const last = replies.length - 1
  return replies.map((reply, index) => (index === last ? hideNextSteps(reply) : (readBlockAtEnd(reply)?.text ?? reply)))
}

/** A finished turn's replies for an agent to read: without their blocks, the turn's card told as one line after the last. */
export function turnRepliesAsText(replies: readonly string[]): string[] {
  const { texts, nextSteps } = splitTurnReplies(replies)
  const last = texts.length - 1
  if (!nextSteps) return texts
  return texts.map((text, index) => (index === last ? `${text}\n\nNext steps: ${nextStepsLine(nextSteps)}`.trim() : text))
}

/** A reply that may still be streaming, without a block at its end, however much of it has come. */
export function hideNextSteps(reply: string): string {
  const block = blockAtEnd(reply)
  if (block) return reply.slice(0, block.start).trimEnd()
  // The fence itself still coming: "``", "```next-st".
  const start = reply.lastIndexOf('\n') + 1
  const opening = /^ {0,3}(`{1,}|~{1,})([a-z-]*)$/i.exec(reply.slice(start))
  if (!opening || !TAG.startsWith(opening[2]!.toLowerCase()) || (opening[2] && opening[1]!.length < 3)) return reply
  return inFence(reply.slice(0, start)) ? reply : reply.slice(0, start).trimEnd()
}

/** Whether text that goes on after `text` would be inside a code fence. */
function inFence(text: string): boolean {
  let open: string | null = null
  for (const line of text.split('\n')) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r$/, ''))
    if (!fence) continue
    if (open === null) {
      if (!(fence[1]![0] === '`' && fence[2]!.includes('`'))) open = fence[1]!
    } else if (fence[1]![0] === open[0] && fence[1]!.length >= open.length && !fence[2]!.trim()) open = null
  }
  return open !== null
}

/** Next steps as one line: what they ask of the person, then what the agent will do. */
export function nextStepsLine(steps: NextSteps): string {
  const you = steps.you.map(({ text, command }) => (command ? `${text} (run in ${command.shell}: ${command.code})` : text))
  const parts = [
    you.length > 0 ? `for the person: ${you.join('; ')}` : steps.ask ? '' : 'nothing for the person',
    steps.ask ? `asks: ${steps.ask.text} (${steps.ask.options.join(' / ')})` : '',
    steps.agent.length > 0 ? `the agent will next: ${steps.agent.join('; ')}` : ''
  ]
  return parts.filter(Boolean).join('. ').replace(/\s+/g, ' ').trim()
}

/** The block's body; throws when a part of it has no place on the card. */
function readNextSteps(body: string): NextSteps {
  const fields = readNextStepsYaml(body)
  const you = fields.you.map(personAction)
  const agent = fields.agent.map(plainText)
  const question = fields.ask.map(plainText)
  const options = splitAnswers(fields.options.map(plainText))
  if (question.length > 1) throw new Error('More than one question')
  if ((question.length === 1) !== options.length > 0 || options.length > MAX_OPTIONS) throw new Error('A question needs its answers')
  return { you, agent, ...(question.length === 1 ? { ask: { text: question[0]!, options } } : {}) }
}

function plainText(entry: NextStepsEntry): string {
  if (entry.text === undefined || entry.run !== undefined || entry.shell !== undefined) throw new Error('Only text goes here')
  return entry.text
}

/** "Ship it / Wait", "Yes, No" or "はい、いいえ" in place of a list. */
function splitAnswers(options: string[]): string[] {
  if (options.length !== 1) return options
  for (const mark of [/\s[/|／]\s/, /[、，]/, /,\s/]) {
    const parts = options[0]!.split(mark).map((part) => part.trim()).filter(Boolean)
    if (parts.length > 1) return parts
  }
  return options
}

function personAction(entry: NextStepsEntry): PersonAction {
  // Line ends as Unix ones; blank lines around the command dropped, its indentation kept.
  const code = (entry.run ?? '').replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd()
  const text = entry.text ?? code.split('\n')[0]!.trim()
  if (!text) throw new Error('An action without text')
  if (!code) {
    if (entry.shell !== undefined) throw new Error('A shell without a command')
    return { text }
  }
  const shell = (entry.shell ?? 'powershell').toLowerCase()
  return { text, command: { shell: /^[a-z0-9+#._-]{1,24}$/.test(shell) ? shell : 'powershell', code } }
}
