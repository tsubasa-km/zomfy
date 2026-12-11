import { createContext } from 'react'
import type { TurnPhase } from '@zomfy/protocol'
import { threadNeedsPerson } from '@/lib/turn-phase'
import type { NextStepsRow } from './native-chat-next-steps-rows'
import type { TranscriptRowModel } from './native-chat-transcript-model'

// docs/specs/composer-waiting-glow.md: the one place in a thread that glows, where the person acts
// next — a waiting question or approval card, the Next steps question, or the composer.

export type WaitingGlowTarget = { at: 'card' } | { at: 'next-steps'; row: NextStepsRow } | { at: 'composer' } | null

/** The thread's last Next steps card, when it asked a question and nothing was sent after it. */
export function openNextStepsQuestion(rows: readonly TranscriptRowModel[]): NextStepsRow | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!
    if (row.kind === 'user') return null
    if (row.kind === 'next-steps') return row.card.ask && row.followUp === undefined ? row : null
  }
  return null
}

/**
 * Where the glow goes, when the thread needs the person (threadNeedsPerson, the sidebar's rule too):
 * a card that waits wins, then on Your turn the Next steps question, else the composer. Nothing
 * glows once the agent's prompt cache has gone cold (`warm` false).
 */
export function waitingGlowTarget(
  phase: TurnPhase,
  cardWaiting: boolean,
  rows: readonly TranscriptRowModel[],
  warm = true
): WaitingGlowTarget {
  if (!threadNeedsPerson(phase, cardWaiting, warm)) return null
  if (cardWaiting) return { at: 'card' }
  const row = openNextStepsQuestion(rows)
  return row ? { at: 'next-steps', row } : { at: 'composer' }
}

/** The Next steps row whose question glows, for the card that draws it. */
export const NextStepsGlowContext = createContext<NextStepsRow | null>(null)
