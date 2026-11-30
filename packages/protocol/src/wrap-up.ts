// The wrap_up tool's card: what an agent hands the person at the end of a working turn. The tool
// call itself is the transcript item (its input is kept and replayed like any call's), so the
// window reads this shape straight from the call's input.

/** 'agent': the agent can do it next; 'person': the person must do or decide it; else whoever is named. */
export type WrapUpOwner = 'agent' | 'person' | (string & {})

/** A command a person action asks them to run, shown with the transcript's Run and copy. */
export interface WrapUpCommand {
  /** The code fence language it is shown and run as: `powershell`, `bash`, `cmd`…; `powershell` when the agent left it out. */
  shell: string
  code: string
}

export interface WrapUpStep {
  owner: WrapUpOwner
  text: string
  /** A person action that is "run this": the command, in its shell. */
  command?: WrapUpCommand
}

/** The shells the tool offers; others an agent writes are kept as their fence language. */
export const WRAP_UP_SHELLS = ['powershell', 'pwsh', 'bash', 'sh', 'zsh', 'cmd'] as const

export interface WrapUpQuestion {
  text: string
  /** Two to four answers; pressing one sends it as the next prompt. */
  options: string[]
}

/**
 * A card as the window shows it. New calls send `personActions` (instructions to the person) and
 * `agentSteps`; both land in `steps`, the person's first, owned 'person' and 'agent'. Older calls
 * send `summary` and owner-tagged `steps`, kept as they were.
 */
export interface WrapUpCard {
  /** Older calls only; '' for new ones (the recap belongs in the reply). */
  summary: string
  steps: WrapUpStep[]
  question?: WrapUpQuestion
}

/** What the card leads with: the person's actions, and steps for someone they must chase. */
export function personActionsOf(card: WrapUpCard): WrapUpStep[] {
  return card.steps.filter((step) => step.owner !== 'agent')
}

/** The agent's own next steps, shown quieter below the person's. */
export function agentStepsOf(card: WrapUpCard): WrapUpStep[] {
  return card.steps.filter((step) => step.owner === 'agent')
}

/** The tool as agents name it inside the harness MCP server. */
export const WRAP_UP_TOOL_NAME = 'wrap_up'

/** Appended to a chat's instructions so agents find the tool, which loads through tool search. */
export const WRAP_UP_HINT = `When you end a turn in which you worked (changed files, ran commands, investigated), finish in this order. Once the work is done, call the \`harness\` wrap_up tool as your last tool call (load it with tool search at that point if it is not loaded). It shows the person a Next steps card that holds only what comes next: personActions, what the person should do next as short instructions to them ({ text: "Update the app to 0.2.60" }), empty if nothing needs them; when an action is to run a command, put it in the action's command ({ shell: "powershell", code }; PowerShell unless it is for another shell) so the person can run it with one click; optionally agentSteps, your own next steps; and, when their first action is a decision, a question with answer options. Then write your complete answer as the final reply text, after the call: what you found, what you did and checked. Thinking is not shown to the person, so an answer drafted there never reaches them.`

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * A wrap_up call's input as a card, or null when it has nothing to show. Lenient: an agent's odd
 * step or option is dropped, not the whole card; owner names are matched loosely ("Claude" is the agent).
 */
export function normalizeWrapUp(input: unknown): WrapUpCard | null {
  if (typeof input !== 'object' || input === null) return null
  const fields = input as Record<string, unknown>
  const summary = text(fields.summary) ?? ''
  const list = (value: unknown, owner: WrapUpOwner): WrapUpStep[] =>
    (Array.isArray(value) ? value : []).flatMap((step): WrapUpStep[] => {
      if (typeof step === 'string') return text(step) ? [{ owner, text: step.trim() }] : []
      if (typeof step !== 'object' || step === null) return []
      const s = step as Record<string, unknown>
      const command = wrapUpCommand(s.command)
      const body = text(s.text) ?? (command ? command.code.split('\n')[0]!.trim() : null)
      return body ? [{ owner: wrapUpOwner(text(s.owner) ?? owner), text: body, ...(command ? { command } : {}) }] : []
    })
  // New calls: the person's actions, then the agent's; older ones: owner-tagged steps.
  const steps = [...list(fields.personActions, 'person'), ...list(fields.agentSteps, 'agent'), ...list(fields.steps, 'agent')]
  const q = typeof fields.question === 'object' && fields.question !== null ? (fields.question as Record<string, unknown>) : null
  const options = q && Array.isArray(q.options) ? q.options.map(text).filter((o): o is string => o !== null).slice(0, 4) : []
  const question = q && text(q.text) && options.length > 0 ? { text: text(q.text)!, options } : undefined
  // An empty personActions is a card too: it says nothing needs the person.
  if (!summary && steps.length === 0 && !question && !Array.isArray(fields.personActions)) return null
  return { summary, steps, ...(question ? { question } : {}) }
}

/** An action's command, or undefined when it has no code; a bare string is PowerShell code. */
export function wrapUpCommand(value: unknown): WrapUpCommand | undefined {
  const fields = typeof value === 'string' ? { code: value } : typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
  if (!fields) return undefined
  // Line ends as Unix ones; blank lines around the command dropped, its indentation kept.
  const code = typeof fields.code === 'string' ? fields.code.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+|\s+$/g, '') : ''
  if (!code.trim()) return undefined
  const shell = (text(fields.shell) ?? text(fields.language) ?? 'powershell').toLowerCase()
  return { shell: /^[a-z0-9+#._-]{1,24}$/.test(shell) ? shell : 'powershell', code }
}

/** An owner as written by an agent or in a recap's 〔…〕 tag, as the card's kinds. */
export function wrapUpOwner(raw: string): WrapUpOwner {
  const name = raw.trim()
  const key = name.toLowerCase()
  if (['agent', 'claude', 'assistant', 'ai', 'codex', 'gemini', 'me', 'わたし', '私'].includes(key)) return 'agent'
  if (['person', 'you', 'user', 'あなた', 'ユーザー', '本人'].includes(key)) return 'person'
  return name
}
