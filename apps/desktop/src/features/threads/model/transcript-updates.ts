// What a streamed ACP session update does to a thread's transcript (plan steps L8, L8b), and a replayed
// transcript folded in one write (docs/specs/light-long-threads.md): called by the coordinator
// app/thread-events.ts for the daemon link's events; it writes only the threads' own transcript store.

import type * as acp from '@agentclientprotocol/sdk'
import { WORKFLOW_META,
  CHAT_META,
  TURN_RECOVERY_META,
  chatAgentLabel,
  isChatAgentId,
  promptOrigin,
  type PromptOrigin,
  type TurnResumeKind
} from '@zomfy/protocol'
import type { ChatImage, ThreadItem } from './types'
import { getThreads, isTranscriptLoaded } from './selectors'
import { loadTranscript, updateTranscript } from './thread-writes'
import { stopOpenTools, updatedToolStatus } from '@/stopped-tools'
import { turnEndMeta } from '@/turn-end-meta'
import { t } from '@/i18n/i18n'

/** Folds one ACP session update into the window's transcript (a usage update is app/chat-usage-events'). */
export function applyChatUpdate({ sessionId, update }: acp.SessionNotification): void {
  // A tab that has not replayed its transcript would get a fragment; load fills it in later.
  if (!getThreads().some((s) => s.id === sessionId && isTranscriptLoaded(s.id))) return
  updateTranscript(sessionId, (items) => {
    const fold = new TranscriptFold(items.slice(), false)
    // An update that changes nothing leaves the transcript as it was, so nobody hears of it.
    return fold.apply(update) ? fold.items : items
  })
}

/**
 * A replayed transcript, in one write and one notification however long it is: what survives a replay
 * (an approval asked before it), the replay and the live updates that raced it folded in, and the
 * approvals still waiting moved under the replayed history, where the live turn is.
 */
export function applyReplayedTranscript(sessionId: string, notifications: readonly acp.SessionNotification[]): void {
  loadTranscript(sessionId, (kept) => {
    const fold = new TranscriptFold(kept, true)
    for (const notification of notifications) fold.apply(notification.update)
    const open = (i: ThreadItem) => i.kind === 'permission' && i.chosen === null
    return [...fold.items.filter((i) => !open(i)), ...fold.items.filter(open)]
  })
}

/**
 * A transcript being folded update by update. It owns `items` and changes it in place (an item that
 * changes is a new object, so rows that compare by identity redraw); with `indexed`, it keeps where each
 * tool call and compaction stands, so a long replay does not search the list for every update.
 */
class TranscriptFold {
  private readonly tools: Map<string, number> | null
  private readonly compactions: Map<string, number> | null

  constructor(
    public items: ThreadItem[],
    indexed: boolean
  ) {
    this.tools = indexed ? new Map() : null
    this.compactions = indexed ? new Map() : null
    items.forEach((item, index) => this.note(item, index))
  }

  /** Applies one update; false when it changes nothing. */
  apply(update: acp.SessionUpdate): boolean {
    switch (update.sessionUpdate) {
      case 'user_message_chunk':
        return this.appendUserContent(update.content, update.messageId ?? undefined, resumeKind(update._meta), update._meta)
      case 'agent_message_chunk':
        return update.content.type === 'text' && this.appendText('agent', update.content.text)
      case 'agent_thought_chunk':
        return update.content.type === 'text' && this.appendText('thought', update.content.text)
      case 'tool_call': {
        const toolName = metaString(update._meta, CHAT_META.toolName)
        const parentId = metaString(update._meta, CHAT_META.parentToolCallId)
        return this.upsertTool(update.toolCallId, {
          title: update.title,
          toolKind: update.kind ?? 'other',
          status: update.status ?? 'pending',
          input: update.rawInput ?? null,
          ...(toolName ? { toolName } : {}),
          parentId: parentId ?? null
        })
      }
      case 'tool_call_update':
        return this.upsertTool(update.toolCallId, {
          ...(update.title ? { title: update.title } : {}),
          // A call its stopped turn closed reads as stopped, not failed (stopped-tool-calls.md).
          ...(update.status ? { status: updatedToolStatus(update.status, update._meta) } : {}),
          ...(update.content ? { output: toolOutputText(update.content), images: toolOutputImages(update.content) } : {})
        })
      case 'plan':
        // An ACP plan is the whole list each time, as a TodoWrite call is; it reads as one.
        return this.push({
          kind: 'tool',
          id: `plan:${this.items.length}`,
          title: t('Plan'),
          toolKind: 'think',
          toolName: 'TodoWrite',
          status: 'completed',
          input: { todos: update.entries.map((e) => ({ content: e.content, status: e.status })) },
          output: '',
          parentId: null
        })
      case 'notice': {
        const turnEnd = turnEndMeta(update._meta)
        const runId = update._meta?.[WORKFLOW_META.run]
        // Transcripts written before the daemon closed them still hold the stopped turn's open calls.
        if (turnEnd) this.items = stopOpenTools(this.items)
        return this.push({
          kind: 'notice',
          text: agentSwitchText(update._meta) ?? update.title,
          severity: update.severity,
          ...(turnEnd ? { turnEnd } : {}),
          ...(typeof runId === 'string' ? { runId } : {})
        })
      }
      case 'compaction_update': {
        const item: ThreadItem = { kind: 'compaction', id: update.compactionId, status: update.status }
        const index = this.compactions ? (this.compactions.get(update.compactionId) ?? -1) : this.items.findIndex((i) => i.kind === 'compaction' && i.id === update.compactionId)
        if (index === -1) return this.push(item)
        this.items[index] = item
        return true
      }
      default:
        return false
    }
  }

  /** Where a tool call or compaction stands: the first of its id, as a search from the start would find. */
  private note(item: ThreadItem, index: number): void {
    if (item.kind === 'tool' && this.tools && !this.tools.has(item.id)) this.tools.set(item.id, index)
    if (item.kind === 'compaction' && this.compactions && !this.compactions.has(item.id)) this.compactions.set(item.id, index)
  }

  private push(item: ThreadItem): true {
    this.items.push(item)
    this.note(item, this.items.length - 1)
    return true
  }

  /** Streams arrive as many small chunks; merge them into the trailing item of the same kind. */
  private appendText(kind: 'user' | 'agent' | 'thought', text: string): true {
    const last = this.items.at(-1)
    if (last?.kind !== kind) return this.push({ kind, text })
    this.items[this.items.length - 1] = { kind, text: last.text + text }
    return true
  }

  private upsertTool(toolId: string, patch: Partial<Extract<ThreadItem, { kind: 'tool' }>>): true {
    const index = this.tools ? (this.tools.get(toolId) ?? -1) : this.items.findIndex((item) => item.kind === 'tool' && item.id === toolId)
    if (index === -1) {
      return this.push({ kind: 'tool', id: toolId, title: t('Tool'), toolKind: 'other', status: 'pending', input: null, output: '', ...patch })
    }
    const current = this.items[index]
    if (current?.kind === 'tool') this.items[index] = { ...current, ...patch }
    return true
  }

  /** A prompt's blocks share one messageId; text and images gather on its one bubble. */
  private appendUserContent(
    content: acp.ContentBlock,
    messageId: string | undefined,
    resumed: TurnResumeKind | null,
    meta: Record<string, unknown> | null | undefined
  ): boolean {
    if (content.type !== 'text' && content.type !== 'image') return false
    const last = this.items.at(-1)
    const same = last?.kind === 'user' && (messageId === undefined || last.messageId === messageId)
    const base: Extract<ThreadItem, { kind: 'user' }> =
      same && last?.kind === 'user'
        ? last
        : { kind: 'user', text: '', ...(messageId ? { messageId } : {}), ...(resumed ? { resumed } : {}), ...originOf(meta, content) }
    const next: ThreadItem =
      content.type === 'text'
        ? { ...base, text: base.text ? `${base.text}\n${content.text}` : content.text }
        : { ...base, images: [...(base.images ?? []), { mimeType: content.mimeType, data: content.data }] }
    if (same) this.items[this.items.length - 1] = next
    else this.push(next)
    return true
  }
}

/** Who wrote the prompt, when the harness did (a workflow step's question or instructions). */
function originOf(meta: Record<string, unknown> | null | undefined, content: acp.ContentBlock): { origin?: PromptOrigin } {
  const origin = promptOrigin(meta, content.type === 'text' ? content.text : '')
  return origin ? { origin } : {}
}

const RESUME_KINDS: readonly TurnResumeKind[] = ['continue', 'retry', 'resume', 'auto', 'moved']

function resumeKind(meta: Record<string, unknown> | null | undefined): TurnResumeKind | null {
  const value = meta?.[TURN_RECOVERY_META.resumed]
  return RESUME_KINDS.find((kind) => kind === value) ?? null
}

/** The daemon's notice of a changed agent, in the window's language; null for any other notice. */
function agentSwitchText(meta: Record<string, unknown> | null | undefined): string | null {
  const value = meta?.[CHAT_META.agentSwitch]
  if (typeof value !== 'object' || value === null) return null
  const { from, to, resumed } = value as { from?: unknown; to?: unknown; resumed?: unknown }
  if (!isChatAgentId(from) || !isChatAgentId(to)) return null
  const names = { from: chatAgentLabel(from), to: chatAgentLabel(to) }
  return resumed === true
    ? t("Switched from {from} to {to}. {to} resumes its own conversation and gets a selection of what happened since, not {from}'s full context.", names)
    : t("Switched from {from} to {to}. {to} gets a selection of this conversation, not {from}'s full context.", names)
}


function metaString(meta: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = meta?.[key]
  return typeof value === 'string' ? value : null
}

function toolOutputImages(content: acp.ToolCallContent[]): ChatImage[] {
  return content.flatMap((part) =>
    part.type === 'content' && part.content.type === 'image' ? [{ mimeType: part.content.mimeType, data: part.content.data }] : []
  )
}

function toolOutputText(content: acp.ToolCallContent[]): string {
  return content
    .map((part) => (part.type === 'content' && part.content.type === 'text' ? part.content.text : ''))
    .join('\n')
}
