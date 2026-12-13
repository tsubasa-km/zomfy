// Turns a chat's ACP `session/update` stream into the items the Chat screen shows, the essentials of
// the desktop's chat-transcript.ts: message chunks merged, thoughts, one item per tool call (its
// updates folded in), the latest plan, and notices. Usage, modes and commands are ignored.

import type * as acp from '@agentclientprotocol/sdk'
import { CHAT_META, hideTurnNextSteps, splitTurnReplies, TURN_RECOVERY_META, WORKFLOW_META, type NextSteps, type TurnEndMeta } from '@zomfy/protocol'

export type PlanEntry = { content: string; status: string; priority?: string }

export type TranscriptItem =
  | { kind: 'user'; id: string; text: string; messageId?: string }
  | { kind: 'agent'; id: string; text: string }
  | { kind: 'thought'; id: string; text: string }
  | {
      kind: 'tool'
      id: string
      toolCallId: string
      title: string
      toolKind: string
      status: string
      /** Claude's tool name (Bash, Edit, Task…), when the daemon reports it. */
      toolName?: string
      input: unknown
      output: string
    }
  | { kind: 'plan'; id: string; entries: PlanEntry[] }
  /**
   * `runId`: the workflow run this chat started, drawn as a live chip under the notice. `turnEnd`:
   * how the turn before it ended, when the notice says (a usage limit with its reset, change 11).
   */
  | { kind: 'notice'; id: string; title: string; description?: string; severity: string; runId?: string; turnEnd?: TurnEndMeta }

export type SessionUpdate = acp.SessionNotification['update']

const metaString = (meta: Record<string, unknown> | null | undefined, key: string): string | undefined => {
  const value = meta?.[key]
  return typeof value === 'string' ? value : undefined
}

/** A notice's turn-end marker, as the daemon writes it; anything else is no marker. */
function turnEndOf(value: unknown): TurnEndMeta | null {
  if (typeof value !== 'object' || value === null || !('reason' in value)) return null
  if (value.reason === 'usage-limit') {
    const resetsAt = 'resetsAt' in value && typeof value.resetsAt === 'number' ? value.resetsAt : null
    return { reason: 'usage-limit', resetsAt }
  }
  if (value.reason === 'interrupted') return { reason: 'interrupted' }
  if (value.reason === 'error') return { reason: 'error' }
  return null
}

function toolOutputText(content: readonly acp.ToolCallContent[]): string {
  return content
    .map((part) => {
      if (part.type === 'content' && part.content.type === 'text') return part.content.text
      if (part.type === 'diff') return `${part.path}`
      return ''
    })
    .filter(Boolean)
    .join('\n')
}

/** Folds one update into the items; returns the same array when it changes nothing shown. */
export function applyUpdate(items: readonly TranscriptItem[], update: SessionUpdate): TranscriptItem[] {
  const last = items.at(-1)
  const nextId = (kind: string): string => `${kind}:${items.length}`
  switch (update.sessionUpdate) {
    case 'user_message_chunk': {
      if (update.content.type !== 'text') return items as TranscriptItem[]
      const messageId = update.messageId ?? undefined
      if (last?.kind === 'user' && (messageId === undefined || last.messageId === messageId)) {
        const text = last.text ? `${last.text}\n${update.content.text}` : update.content.text
        return [...items.slice(0, -1), { ...last, text }]
      }
      return [...items, { kind: 'user', id: nextId('user'), text: update.content.text, ...(messageId ? { messageId } : {}) }]
    }
    case 'agent_message_chunk':
    case 'agent_thought_chunk': {
      if (update.content.type !== 'text') return items as TranscriptItem[]
      const kind = update.sessionUpdate === 'agent_message_chunk' ? 'agent' : 'thought'
      if (last?.kind === kind) return [...items.slice(0, -1), { ...last, text: last.text + update.content.text }]
      return [...items, { kind, id: nextId(kind), text: update.content.text }]
    }
    case 'tool_call': {
      const toolName = metaString(update._meta, CHAT_META.toolName)
      return upsertTool(items, update.toolCallId, {
        title: update.title,
        toolKind: update.kind ?? 'other',
        status: update.status ?? 'pending',
        input: update.rawInput ?? null,
        ...(toolName ? { toolName } : {}),
        ...(update.content ? { output: toolOutputText(update.content) } : {})
      })
    }
    case 'tool_call_update':
      return upsertTool(items, update.toolCallId, {
        ...(update.title ? { title: update.title } : {}),
        // A call a stopped turn left open is sent as failed for other clients; it reads as stopped
        // (docs/specs/stopped-tool-calls.md).
        ...(update.status ? { status: update._meta?.[TURN_RECOVERY_META.toolStopped] === true ? 'stopped' : update.status } : {}),
        ...(update.kind ? { toolKind: update.kind } : {}),
        ...(update.rawInput !== undefined && update.rawInput !== null ? { input: update.rawInput } : {}),
        ...(update.content ? { output: toolOutputText(update.content) } : {})
      })
    case 'plan': {
      // A plan is the whole list each time: the newest replaces one that is still the last item.
      const entries = update.entries.map((e) => ({ content: e.content, status: e.status, priority: e.priority }))
      if (last?.kind === 'plan') return [...items.slice(0, -1), { ...last, entries }]
      return [...items, { kind: 'plan', id: nextId('plan'), entries }]
    }
    case 'notice': {
      const runId = metaString(update._meta, WORKFLOW_META.run)
      const turnEnd = turnEndOf(update._meta?.[TURN_RECOVERY_META.turnEnd])
      return [
        ...items,
        {
          kind: 'notice',
          id: nextId('notice'),
          title: update.title,
          ...(update.description ? { description: update.description } : {}),
          severity: update.severity,
          ...(runId ? { runId } : {}),
          ...(turnEnd ? { turnEnd } : {})
        }
      ]
    }
    default:
      return items as TranscriptItem[]
  }
}

function upsertTool(
  items: readonly TranscriptItem[],
  toolCallId: string,
  patch: Partial<Extract<TranscriptItem, { kind: 'tool' }>>
): TranscriptItem[] {
  const index = items.findIndex((item) => item.kind === 'tool' && item.toolCallId === toolCallId)
  if (index === -1) {
    return [
      ...items,
      {
        kind: 'tool',
        id: `tool:${toolCallId}`,
        toolCallId,
        title: 'Tool',
        toolKind: 'other',
        status: 'pending',
        input: null,
        output: '',
        ...patch
      }
    ]
  }
  const next = items.slice()
  const current = next[index]
  if (current?.kind === 'tool') next[index] = { ...current, ...patch }
  return next
}

export function transcriptFrom(updates: readonly SessionUpdate[]): TranscriptItem[] {
  return updates.reduce<TranscriptItem[]>((items, update) => applyUpdate(items, update), [])
}

/** The prompt "Ask to do this" sends: a step the agent offered, named so it knows which (as the desktop's). */
export const stepFollowUp = (step: string, t: (key: string, vars?: Record<string, string>) => string): string =>
  t('Please go ahead with this next step: {step}', { step })

/** An MCP tool's wire name (`mcp__server__tool`) as "server · tool"; other names as they are. */
export function toolName(name: string): string {
  const parts = /^mcp__(.+?)__(.+)$/.exec(name)
  return parts ? `${parts[1]} · ${parts[2]}` : name
}

/** One line for a collapsed tool call: its title, or the command it runs. */
export function toolSummary(item: Extract<TranscriptItem, { kind: 'tool' }>): string {
  const input = item.input as Record<string, unknown> | null
  const command = typeof input?.command === 'string' ? input.command : null
  const title = toolName(item.title && item.title !== 'Tool' ? item.title : (item.toolName ?? 'Tool'))
  return (command && !title.includes(command) ? `${title}: ${command}` : title).split('\n')[0]!
}

type StepItem = Extract<TranscriptItem, { kind: 'thought' | 'tool' }>

/** What the Chat screen lists: the items, a finished turn's steps folded into one row, and the Next steps card. */
export type ShownItem =
  | TranscriptItem
  /** `followUp`: the prompt the person sent next, so an answered question or asked step shows it. */
  | { kind: 'next-steps'; id: string; steps: NextSteps; followUp?: string }
  | { kind: 'steps'; id: string; items: StepItem[] }

/** A steps row's marks: how many calls finished, failed, were stopped or are still open, and how many thoughts. */
export function stepCounts(items: readonly StepItem[]): { done: number; failed: number; stopped: number; open: number; thoughts: number } {
  const tools = items.filter((item) => item.kind === 'tool')
  const done = tools.filter((t) => t.status === 'completed').length
  const failed = tools.filter((t) => t.status === 'failed').length
  const stopped = tools.filter((t) => t.status === 'stopped').length
  return { done, failed, stopped, open: tools.length - done - failed - stopped, thoughts: items.length - tools.length }
}

/**
 * The items with the last next-steps block written in each turn shown as its card, under the
 * turn's last reply, and every block that ends a reply taken out of it
 * (docs/specs/next-steps-card.md); the running turn hides its blocks until it ends.
 */
export function shownItems(items: readonly TranscriptItem[], running: boolean): ShownItem[] {
  const shown: ShownItem[] = []
  let start = 0
  for (let index = 0; index <= items.length; index++) {
    const item = items[index]
    if (item && item.kind !== 'user') continue
    const turn = shownTurn(items.slice(start, index), running && !item)
    const card = turn.findLast((shownItem) => shownItem.kind === 'next-steps')
    shown.push(...turn.map((shownItem) => (shownItem === card && item?.kind === 'user' ? { ...card, followUp: item.text } : shownItem)))
    if (item) shown.push(item)
    start = index + 1
  }
  return shown
}

/** One turn's items, the prompt that starts it left out. */
function shownTurn(turn: readonly TranscriptItem[], running: boolean): ShownItem[] {
  const replies = turn.filter((item) => item.kind === 'agent')
  const said = replies.map((item) => item.text)
  const { texts, nextSteps } = running ? { texts: hideTurnNextSteps(said), nextSteps: null } : splitTurnReplies(said)
  const last = replies.at(-1)
  let reply = 0
  const shown = turn.flatMap((item): ShownItem[] => {
    if (item.kind !== 'agent') return [item]
    const text = texts[reply++]!
    const kept: ShownItem[] = text.trim() ? [text === item.text ? item : { ...item, text }] : []
    return item === last && nextSteps ? [...kept, { kind: 'next-steps', id: `next-steps:${item.id}`, steps: nextSteps }] : kept
  })
  return running ? shown : foldSteps(shown)
}

const isStep = (item: ShownItem): item is StepItem => item.kind === 'thought' || item.kind === 'tool'

/**
 * A finished turn's thinking and tool calls as one row where its first step was, so its replies and
 * Next steps come right after the prompt (docs/specs/mobile/catch-up-2026-12.md, change 2, decision 3).
 */
function foldSteps(turn: readonly ShownItem[]): ShownItem[] {
  const steps = turn.filter(isStep)
  if (steps.length === 0) return [...turn]
  const first = steps[0]!
  return turn.flatMap((item): ShownItem[] => (item === first ? [{ kind: 'steps', id: `steps:${first.id}`, items: steps }] : isStep(item) ? [] : [item]))
}
