import type * as acp from '@agentclientprotocol/sdk'
import { agentEras } from './agent-handoff.ts'

export interface CodexForkPoint {
  messageId: string | null
  text: string
  uniqueText: boolean
}

export const UNKNOWN_CODEX_FORK_POINT = 'Codex could not identify that exchange in its saved conversation'

type Update = acp.SessionUpdate

/** Zomfy's prompt IDs are local. Match the reply's Codex item ID, or unambiguous text in older histories. */
export function codexForkExchange(
  transcript: readonly Update[],
  messageId: string
): { transcript: Update[]; point: CodexForkPoint | null } {
  const start = transcript.findIndex((row) => row.sessionUpdate === 'user_message_chunk' && row.messageId === messageId)
  if (start === -1) throw new Error('That message is not in this conversation')
  const eras = agentEras(transcript, 'codex')
  const era = eras.find(({ start: first, end }) => first <= start && start < end)
  const next = transcript.findIndex((row, index) =>
    index > start && row.sessionUpdate === 'user_message_chunk' && !!row.messageId && row.messageId !== messageId
  )
  const end = Math.min(next === -1 ? transcript.length : next, era?.end ?? transcript.length)
  const replies = era?.agent === 'codex' ? codexReplies(transcript, start, end) : []
  const reply = replies.at(-1)
  const copies = reply ? eras
    .filter(({ agent }) => agent === 'codex')
    .flatMap(({ start, end }) => codexReplies(transcript, start, end))
    .filter(({ text }) => text.trim() === reply.text.trim()) : []
  return {
    transcript: transcript.slice(0, end),
    point: reply ? { ...reply, uniqueText: copies.length === 1 } : null
  }
}

function codexReplies(transcript: readonly Update[], start: number, end: number): Omit<CodexForkPoint, 'uniqueText'>[] {
  const replies: Omit<CodexForkPoint, 'uniqueText'>[] = []
  let previous: Omit<CodexForkPoint, 'uniqueText'> | undefined
  for (const row of transcript.slice(start, end)) {
    if (row.sessionUpdate !== 'agent_message_chunk' || row.content.type !== 'text') {
      if (row.sessionUpdate === 'user_message_chunk') previous = undefined
      continue
    }
    const messageId = row.messageId ?? null
    // Imported Codex rollouts have no item IDs. There is a separate update for each complete reply.
    if (!messageId || previous?.messageId !== messageId) {
      previous = { messageId, text: '' }
      replies.push(previous)
    }
    if (previous) previous.text += row.content.text
  }
  return replies.filter(({ text }) => text.trim())
}
