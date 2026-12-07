import { nextStepsAsText } from '@zomfy/protocol'
import type { ThreadItem } from '@/features/threads'

/**
 * A reply as an agent reads it: the next steps that end a turn's last reply told in a line, not as
 * the block they are written in (docs/specs/next-steps-card.md). '' for an item that is no reply.
 */
export function replyForAgents(items: readonly ThreadItem[], index: number): string {
  const item = items[index]
  if (item?.kind !== 'agent') return ''
  const next = items.slice(index + 1).find((later) => later.kind === 'user' || later.kind === 'agent')
  return next?.kind === 'agent' ? item.text : nextStepsAsText(item.text)
}
