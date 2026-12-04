// What a streamed ACP session update does to a thread's transcript (plan step L8): called by the
// coordinator app/thread-events.ts for the daemon link's events. It moves into features/threads/model
// once it writes only the threads' own stores (L8b, after L18).

import type * as acp from '@agentclientprotocol/sdk'
import { WORKFLOW_META,
  CHAT_META,
  TURN_RECOVERY_META,
  chatAgentLabel,
  isChatAgentId,
  promptOrigin,
  type ContextUsageMeta,
  type TurnEndMeta,
  type PromptOrigin,
  type TurnResumeKind
} from '@zomfy/protocol'
import { updateTranscript, type ChatImage, type ThreadItem } from '@/session-store'
import { getThreads, isTranscriptLoaded } from '@/features/threads'
import { stopOpenTools, updatedToolStatus } from '@/stopped-tools'
import { turnEndMeta } from '@/turn-end-meta'
import { patchChatSession } from '@/stores/chat-store'
import { t } from '@/i18n/i18n'

/** Folds one ACP session update into the window's transcript and chat state. */
export function applyChatUpdate({ sessionId, update }: acp.SessionNotification): void {
  // A tab that has not replayed its transcript would get a fragment; load fills it in later.
  if (!getThreads().some((s) => s.id === sessionId && isTranscriptLoaded(s.id))) return
  switch (update.sessionUpdate) {
    case 'user_message_chunk':
      appendUserContent(sessionId, update.content, update.messageId ?? undefined, resumeKind(update._meta), update._meta)
      break
    case 'agent_message_chunk':
      if (update.content.type === 'text') appendText(sessionId, 'agent', update.content.text)
      break
    case 'agent_thought_chunk':
      if (update.content.type === 'text') appendText(sessionId, 'thought', update.content.text)
      break
    case 'tool_call': {
      const toolName = metaString(update._meta, CHAT_META.toolName)
      const parentId = metaString(update._meta, CHAT_META.parentToolCallId)
      upsertTool(sessionId, update.toolCallId, {
        title: update.title,
        toolKind: update.kind ?? 'other',
        status: update.status ?? 'pending',
        input: update.rawInput ?? null,
        ...(toolName ? { toolName } : {}),
        parentId: parentId ?? null
      })
      break
    }
    case 'tool_call_update':
      upsertTool(sessionId, update.toolCallId, {
        ...(update.title ? { title: update.title } : {}),
        // A call its stopped turn closed reads as stopped, not failed (stopped-tool-calls.md).
        ...(update.status ? { status: updatedToolStatus(update.status, update._meta) } : {}),
        ...(update.content ? { output: toolOutputText(update.content), images: toolOutputImages(update.content) } : {})
      })
      break
    case 'usage_update': {
      const meta = contextUsageMeta(update._meta)
      patchChatSession(sessionId, {
        usage: {
          used: update.used,
          size: update.size,
          costUsd: update.cost?.currency === 'USD' ? update.cost.amount : null,
          estimated: meta?.estimated ?? true,
          categories: meta?.categories ?? [],
          items: meta?.items ?? [],
          mcpTools: meta?.mcpTools ?? [],
          memoryFiles: meta?.memoryFiles ?? []
        }
      })
      break
    }
    case 'plan':
      // An ACP plan is the whole list each time, as a TodoWrite call is; it reads as one.
      updateTranscript(sessionId, (items) => [
        ...items,
        {
          kind: 'tool',
          id: `plan:${items.length}`,
          title: t('Plan'),
          toolKind: 'think',
          toolName: 'TodoWrite',
          status: 'completed',
          input: { todos: update.entries.map((e) => ({ content: e.content, status: e.status })) },
          output: '',
          parentId: null
        }
      ])
      break
    case 'notice': {
      const turnEnd = turnEndMeta(update._meta)
      const runId = update._meta?.[WORKFLOW_META.run]
      // Transcripts written before the daemon closed them still hold the stopped turn's open calls.
      if (turnEnd) updateTranscript(sessionId, (items) => stopOpenTools(items))
      pushItem(sessionId, {
        kind: 'notice',
        text: agentSwitchText(update._meta) ?? update.title,
        severity: update.severity,
        ...(turnEnd ? { turnEnd } : {}),
        ...(typeof runId === 'string' ? { runId } : {})
      })
      break
    }
    case 'compaction_update':
      updateTranscript(sessionId, (before) => {
        const index = before.findIndex((i) => i.kind === 'compaction' && i.id === update.compactionId)
        const item: ThreadItem = { kind: 'compaction', id: update.compactionId, status: update.status }
        if (index === -1) return [...before, item]
        const items = before.slice()
        items[index] = item
        return items
      })
      break
  }
}

function pushItem(sessionId: string, item: ThreadItem): void {
  updateTranscript(sessionId, (items) => [...items, item])
}

/** Streams arrive as many small chunks; merge them into the trailing item of the same kind. */
function appendText(id: string, kind: 'user' | 'agent' | 'thought', text: string): void {
  updateTranscript(id, (items) => {
    const last = items.at(-1)
    if (last?.kind === kind) return [...items.slice(0, -1), { kind, text: last.text + text }]
    return [...items, { kind, text }]
  })
}

function upsertTool(
  id: string,
  toolId: string,
  patch: Partial<Extract<ThreadItem, { kind: 'tool' }>>
): void {
  updateTranscript(id, (before) => {
    const index = before.findIndex((item) => item.kind === 'tool' && item.id === toolId)
    if (index === -1) {
      const item: ThreadItem = {
        kind: 'tool',
        id: toolId,
        title: t('Tool'),
        toolKind: 'other',
        status: 'pending',
        input: null,
        output: '',
        ...patch
      }
      return [...before, item]
    }
    const items = before.slice()
    const current = items[index]
    if (current?.kind === 'tool') items[index] = { ...current, ...patch }
    return items
  })
}

/** A prompt's blocks share one messageId; text and images gather on its one bubble. */
function appendUserContent(
  sessionId: string,
  content: acp.ContentBlock,
  messageId: string | undefined,
  resumed: TurnResumeKind | null,
  meta: Record<string, unknown> | null | undefined
): void {
  if (content.type !== 'text' && content.type !== 'image') return
  updateTranscript(sessionId, (items) => {
    const last = items.at(-1)
    const same = last?.kind === 'user' && (messageId === undefined || last.messageId === messageId)
    const base: Extract<ThreadItem, { kind: 'user' }> =
      same && last?.kind === 'user'
        ? last
        : { kind: 'user', text: '', ...(messageId ? { messageId } : {}), ...(resumed ? { resumed } : {}), ...originOf(meta, content) }
    const next: ThreadItem =
      content.type === 'text'
        ? { ...base, text: base.text ? `${base.text}\n${content.text}` : content.text }
        : { ...base, images: [...(base.images ?? []), { mimeType: content.mimeType, data: content.data }] }
    return same ? [...items.slice(0, -1), next] : [...items, next]
  })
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

function contextUsageMeta(meta: Record<string, unknown> | null | undefined): ContextUsageMeta | null {
  const value = meta?.[CHAT_META.contextUsage]
  if (typeof value !== 'object' || value === null || !('estimated' in value) || !('categories' in value)) return null
  const { estimated, categories } = value
  if (typeof estimated !== 'boolean' || !Array.isArray(categories)) return null
  const items = 'items' in value && Array.isArray(value.items) ? value.items : []
  return {
    estimated,
    categories: categories.flatMap((c: unknown) =>
      typeof c === 'object' && c !== null && 'name' in c && 'tokens' in c && typeof c.name === 'string' && typeof c.tokens === 'number'
        ? [
            {
              name: c.name,
              tokens: c.tokens,
              ...('id' in c && typeof c.id === 'string' ? { id: c.id } : {}),
              ...('kind' in c && (c.kind === 'used' || c.kind === 'free' || c.kind === 'buffer' || c.kind === 'deferred') ? { kind: c.kind } : {})
            }
          ]
        : []
    ),
    mcpTools: ('mcpTools' in value && Array.isArray(value.mcpTools) ? value.mcpTools : []).flatMap((m: unknown) =>
      typeof m === 'object' && m !== null && 'name' in m && 'server' in m && 'tokens' in m && typeof m.name === 'string' && typeof m.server === 'string' && typeof m.tokens === 'number'
        ? [{ name: m.name, server: m.server, tokens: m.tokens, loaded: !('loaded' in m) || m.loaded !== false }]
        : []
    ),
    memoryFiles: ('memoryFiles' in value && Array.isArray(value.memoryFiles) ? value.memoryFiles : []).flatMap((f: unknown) =>
      typeof f === 'object' && f !== null && 'path' in f && 'tokens' in f && typeof f.path === 'string' && typeof f.tokens === 'number'
        ? [{ path: f.path, type: 'type' in f && typeof f.type === 'string' ? f.type : '', tokens: f.tokens }]
        : []
    ),
    items: items.flatMap((i: unknown) =>
      typeof i === 'object' &&
      i !== null &&
      'kind' in i &&
      'name' in i &&
      'tokens' in i &&
      (i.kind === 'skill' || i.kind === 'mcp' || i.kind === 'memory' || i.kind === 'agent') &&
      typeof i.name === 'string' &&
      typeof i.tokens === 'number'
        ? [{ kind: i.kind, name: i.name, tokens: i.tokens }]
        : []
    )
  }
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

/**
 * How the chat's latest turn ended short, if it did and nothing came after: the newest item that
 * is not a status line ("Worked for 3s", warnings) is a notice carrying a turn end.
 */
export function latestTurnEnd(items: readonly ThreadItem[]): TurnEndMeta | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (item.kind === 'compaction') continue
    if (item.kind !== 'notice') return null
    if (item.turnEnd) return item.turnEnd
    if (item.severity === 'error') return null
  }
  return null
}
