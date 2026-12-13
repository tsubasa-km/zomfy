// How an ask is shown on the phone (docs/specs/mobile/catch-up-2026-12.md, change 3), as the
// desktop's approval card shows it: options in the asker's order, a split's parts and where they
// merge, a plan to start, and whether a question is answered by one tap. No React Native imports, so
// it is tested with bun.

import type * as acp from '@agentclientprotocol/sdk'
import { SPLIT_FACTS_KEY, type SplitApprovalFacts } from '@zomfy/protocol'
import type { AgentQuestion, PendingAsk } from './asks'

/** Allow first, as the desktop does; the refusal first when the asker leads with it (rejectFirst). */
export function orderedOptions(ask: Pick<PendingAsk, 'options' | 'rejectFirst'>): acp.PermissionOption[] {
  const lead = ask.rejectFirst ? 'reject' : 'allow'
  return [...ask.options].sort((a, b) => Number(b.kind.startsWith(lead)) - Number(a.kind.startsWith(lead)))
}

export interface SplitPart {
  title: string | null
  task: string
  owns: string[]
}

export interface SplitView {
  goal: string | null
  parts: SplitPart[]
  facts: SplitApprovalFacts | null
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null

/** A split_work ask (docs/specs/split-work.md): its goal, parts and the daemon's facts; null for any other ask. */
export function splitViewOf(ask: Pick<PendingAsk, 'toolName' | 'input'>): SplitView | null {
  if (!ask.toolName?.endsWith('__split_work')) return null
  const input = record(ask.input)
  if (!input || !Array.isArray(input.parts) || input.parts.length === 0) return null
  const parts = input.parts.flatMap((raw): SplitPart[] => {
    const part = record(raw)
    if (!part) return []
    return [
      {
        title: typeof part.title === 'string' ? part.title : null,
        task: typeof part.task === 'string' ? part.task.replace(/\s+/g, ' ').trim() : '',
        owns: Array.isArray(part.owns) ? part.owns.filter((o): o is string => typeof o === 'string') : []
      }
    ]
  })
  const rawFacts = record(input[SPLIT_FACTS_KEY])
  const repo = record(rawFacts?.newRepository)
  const facts: SplitApprovalFacts | null =
    rawFacts && typeof rawFacts.mergeInto === 'string'
      ? {
          mergeInto: rawFacts.mergeInto,
          ...(repo ? { newRepository: { leftOut: Array.isArray(repo.leftOut) ? repo.leftOut.filter((f): f is string => typeof f === 'string') : [] } } : {})
        }
      : null
  return { goal: typeof input.goal === 'string' && input.goal.trim() ? input.goal.trim() : null, parts, facts }
}

/** The plan an ExitPlanMode ask asks to start, as Markdown; null for any other ask. */
export function planOf(input: unknown): string | null {
  const plan = record(input)?.plan
  return typeof plan === 'string' && plan.trim() ? plan : null
}

/** One question with single choice: tapping an option answers it, with nothing else to press. */
export const answersOnTap = (questions: readonly AgentQuestion[]): boolean => questions.length === 1 && !questions[0]!.multiSelect
