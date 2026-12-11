import { NotebookPen, ShieldQuestion } from 'lucide-react'
import { answerPermission, type ThreadItem } from '@/features/threads'
import { cn } from '@/lib/utils'
import { NativeChatMarkdown } from './NativeChatMarkdown'
import { shortenPaths } from './native-chat-transcript-model'
import { splitFactsOf, splitPartCount, splitPlanOf } from './split-plan'
import { SplitFacts } from './SplitFacts'
import { terminalSendDetails, terminalSendTitle } from './terminal-send-request'
import { questionsToAnswer } from './agent-questions'
import { NativeChatQuestionCard } from './NativeChatQuestionCard'
import { DockedCard, FoldedLine } from './DockedCard'
import { useWaitingGlow } from './composer-waiting-glow'
import { t } from '@/i18n/i18n'

type Permission = Extract<ThreadItem, { kind: 'permission' }>

function planOf(input: unknown): string | null {
  if (typeof input !== 'object' || input === null || !('plan' in input)) return null
  return typeof input.plan === 'string' && input.plan.trim() ? input.plan : null
}

/** A split's two answers come from the harness in English; this window says them in its own language. */
function optionLabel(option: Permission['options'][number], split: boolean): string {
  if (!split) return option.name
  return option.kind.startsWith('allow') ? t('Split it') : t("Don't split")
}

/** Orca's NativeChatApprovalCard; an ExitPlanMode request shows the plan it asks to start, a split its parts. */
export function NativeChatApprovalCard({
  permission,
  cwd,
  from,
  glow = false
}: {
  permission: Permission
  cwd: string
  /** The helper chat asking, when the ask is shown in the thread it works for. */
  from?: string
  /** The person acts here next: the card's border glows (composer-waiting-glow.md). */
  glow?: boolean
}) {
  const questions = questionsToAnswer(permission)
  const glowing = useWaitingGlow(glow && questions.length === 0)
  if (questions.length > 0) return <NativeChatQuestionCard key={permission.requestId} permission={permission} questions={questions} from={from} glow={glow} />
  // Allow first, as Orca puts the primary choice first; the refusal first when the asker leads with it.
  const lead = permission.rejectFirst ? 'reject' : 'allow'
  const options = [...permission.options].sort((a, b) => Number(b.kind.startsWith(lead)) - Number(a.kind.startsWith(lead)))
  const plan = planOf(permission.input)
  const parts = splitPartCount(permission)
  const splitFacts = splitFactsOf(permission)
  const typing = terminalSendTitle(permission)
  const details = plan ?? splitPlanOf(permission) ?? terminalSendDetails(permission)
  const Icon = details && !typing ? NotebookPen : ShieldQuestion
  const title = plan
    ? permission.title
    : parts !== null
      ? t('Split this work into {count} parts?', { count: parts })
      : (typing ?? t('Allow {action}?', { action: shortenPaths(permission.title, cwd) }))
  return (
    <DockedCard
      key={permission.requestId}
      label={permission.title}
      kind="approval"
      glowing={glowing}
      // Without details it is two or three lines: nothing to resize or fold.
      folded={details ? <FoldedLine icon={<Icon className="size-4 shrink-0" />} text={title} /> : undefined}
      header={
        <div className="flex shrink-0 items-start gap-2">
          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            {from ? (
              <p className="truncate text-xs text-muted-foreground" data-approval-from>
                {t('From "{helper}", working for this thread', { helper: from })}
              </p>
            ) : null}
            <p className="line-clamp-2 text-sm font-semibold break-words text-foreground">
              {title}
              </p>
          </div>
        </div>
      }
    >
      {splitFacts ? <SplitFacts facts={splitFacts} /> : null}
      {details ? (
        <div className="scrollbar-sleek min-h-0 overflow-y-auto rounded-md border border-border px-3 py-2 text-sm">
          <NativeChatMarkdown rowKey={`plan:${permission.requestId}`} content={details} className="text-sm" />
        </div>
      ) : null}
      <div className="flex shrink-0 flex-wrap gap-2">
        {options.map((option, i) => (
          <button
            key={option.optionId}
            data-approval-option={option.optionId}
            type="button"
            onClick={() => answerPermission(permission.requestId, option.optionId)}
            className={cn(
              'rounded-md px-4 py-1.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
              i === 0
                ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                : 'border border-border bg-background text-foreground hover:bg-accent'
            )}
          >
            {optionLabel(option, parts !== null)}
          </button>
        ))}
      </div>
    </DockedCard>
  )
}
