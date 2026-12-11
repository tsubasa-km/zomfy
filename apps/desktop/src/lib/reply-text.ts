import { turnRepliesAsText } from '@zomfy/protocol'
import type { ThreadItem } from '@/features/threads'

/**
 * A reply as an agent reads it: without the next-steps block it ends with, and the last block written
 * in its turn told as a line after the turn's last reply (docs/specs/next-steps-card.md). '' for an
 * item that is no reply.
 */
export function replyForAgents(items: readonly ThreadItem[], index: number): string {
  if (items[index]?.kind !== 'agent') return ''
  let start = index
  while (start > 0 && items[start - 1]!.kind !== 'user') start--
  let end = index + 1
  while (end < items.length && items[end]!.kind !== 'user') end++
  const turn: number[] = []
  for (let at = start; at < end; at++) if (items[at]!.kind === 'agent') turn.push(at)
  return turnRepliesAsText(turn.map((at) => (items[at] as Extract<ThreadItem, { kind: 'agent' }>).text))[turn.indexOf(index)]!
}

/** A chat's last reply as an agent reads it, with the card of its turn even when an earlier reply wrote it; null with none. */
export function lastReplyForAgents(items: readonly ThreadItem[]): string | null {
  const last = items.findLastIndex((item) => item.kind === 'agent')
  return last < 0 ? null : replyForAgents(items, last)
}
