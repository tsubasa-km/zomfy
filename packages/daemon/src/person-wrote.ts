import type * as acp from '@agentclientprotocol/sdk'
import { CHAT_META, MANAGER_MCP_SERVER_NAME, promptOrigin, TURN_RECOVERY_META } from '@zomfy/protocol'

// Whether the person wrote in a thread made before the daemon noted it (SessionRecord.personWrote),
// read once from transcripts (docs/specs/archive-finished-helpers.md): a message no harness marker
// explains, and that no agent's tool call carried, is the person's. A thread's agent may be prompted by
// any other, so callers gather what every thread at hand sent.

/** The prompts a thread's agent sent to others with the manager tools, as their transcripts hold them. */
export function promptsSentBy(transcript: acp.SessionUpdate[]): string[] {
  return transcript.flatMap((update) => {
    if (update.sessionUpdate !== 'tool_call' && update.sessionUpdate !== 'tool_call_update') return []
    const named = update._meta?.[CHAT_META.toolName]
    const tool = typeof named === 'string' ? named : (update.title ?? '')
    if (!tool.includes(MANAGER_MCP_SERVER_NAME)) return []
    const input = update.rawInput && typeof update.rawInput === 'object' ? (update.rawInput as Record<string, unknown>) : {}
    return [input.text, input.prompt].filter((t): t is string => typeof t === 'string').map((t) => t.trim())
  })
}

/** How Claude Code words a background task's end, which starts a turn by itself (background-task-wake.md). */
const BACKGROUND_TASK_DONE = '<task-notification>'

/** The messages in a thread that no harness marker explains: the person's, or another agent's. Trimmed. */
export function unmarkedMessages(transcript: acp.SessionUpdate[]): string[] {
  const messages = new Map<string, { text: string; meta: Record<string, unknown> | null | undefined }>()
  transcript.forEach((update, i) => {
    if (update.sessionUpdate !== 'user_message_chunk') return
    const id = update.messageId ?? String(i)
    const had = messages.get(id)
    const text = update.content.type === 'text' ? update.content.text : ''
    messages.set(id, { text: (had?.text ?? '') + text, meta: had?.meta ?? update._meta })
  })
  return [...messages.values()]
    .filter(({ text, meta }) => !meta?.[TURN_RECOVERY_META.resumed] && !text.startsWith(BACKGROUND_TASK_DONE) && !promptOrigin(meta, text))
    .map(({ text }) => text.trim())
}
