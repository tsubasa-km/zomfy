import { hideTurnNextSteps, splitTurnReplies, type NextSteps } from '@zomfy/protocol'

// A turn's replies and its Next steps card in the transcript's rows (docs/specs/next-steps-card.md):
// the last block written in the turn is the card, under the turn's last reply, and every block
// that ends a reply leaves its row.

/** A turn's Next steps card, under its last reply: the last block written in the turn. */
export type NextStepsRow = {
  kind: 'next-steps'
  card: NextSteps
  /** The prompt that came next, so a step already asked for or an answer already given reads so. */
  followUp?: string
}

type AgentRow = { kind: 'agent'; text: string }

/** How the turn stands: finished, with the prompt that came next if one did, or still running. */
export type TurnEnd = { running: true } | { running: false; followUp?: string }

/**
 * The turn's reply rows in `rows[from..]` without the blocks they end with; once the turn has
 * finished, its card under the last of them. A reply left empty goes. Rows are replaced with new
 * objects, never changed: rows before a fork are shared with the builder forked from.
 */
export function showTurnNextSteps<Row extends { kind: string }>(rows: (Row | AgentRow | NextStepsRow)[], from: number, turn: TurnEnd): void {
  const replies: number[] = []
  for (let index = from; index < rows.length; index++) if (rows[index]!.kind === 'agent') replies.push(index)
  const said = replies.map((index) => (rows[index] as AgentRow).text)
  const { texts, nextSteps } = turn.running ? { texts: hideTurnNextSteps(said), nextSteps: null } : splitTurnReplies(said)
  const card: NextStepsRow | null = nextSteps && !turn.running ? { kind: 'next-steps', card: nextSteps, ...(turn.followUp !== undefined ? { followUp: turn.followUp } : {}) } : null
  for (let k = replies.length - 1; k >= 0; k--) {
    const index = replies[k]!
    const text = texts[k]!
    const shown: (Row | AgentRow | NextStepsRow)[] = text.trim() ? [text === said[k] ? rows[index]! : { kind: 'agent', text }] : []
    if (card && k === replies.length - 1) shown.push(card)
    rows.splice(index, 1, ...shown)
  }
}
