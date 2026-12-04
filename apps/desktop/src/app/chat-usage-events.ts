// What a usage update tells the window about a thread's context use (plan step L8): written to the chat
// store, apart from the transcript. Like the transcript, it is applied only for a thread whose
// transcript this window has; a replayed transcript has just been loaded, so all of its usage applies.

import type * as acp from '@agentclientprotocol/sdk'
import { CHAT_META, type ContextUsageMeta } from '@zomfy/protocol'
import { on } from '@/daemon/events'
import { batchUntilFrame } from '@/session-store'
import { getThreads, isTranscriptLoaded } from '@/features/threads'
import { patchChatSession } from '@/stores/chat-store'

/** Subscribes the chat store's usage to the daemon link's events; returns the function that stops it. */
export function startChatUsageEvents(): () => void {
  const stops = [
    // Drawn once a frame with the transcript's chunks, and only for a transcript this window has.
    on('session/update', (notification) => {
      if (notification.update.sessionUpdate !== 'usage_update') return
      batchUntilFrame(() => {
        if (getThreads().some((s) => s.id === notification.sessionId && isTranscriptLoaded(s.id))) applyUsage(notification)
      })
    }),
    on('session/replayed', ({ notifications }) => {
      for (const notification of notifications) applyUsage(notification)
    })
  ]
  return () => {
    for (const stop of stops) stop()
  }
}

function applyUsage({ sessionId, update }: acp.SessionNotification): void {
  if (update.sessionUpdate !== 'usage_update') return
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
