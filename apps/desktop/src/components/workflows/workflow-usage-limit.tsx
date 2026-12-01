import { ArrowRight, Hourglass } from 'lucide-react'
import {
  chatAgentLabel,
  isChatAgentId,
  isGuardedChatAgent,
  type ChatAgentId,
  type WorkflowRun,
  type WorkflowRunStep,
  type WorkflowUsageLimitAction,
  type WorkflowUsageLimitPolicy
} from '@zomfy/protocol'
import { useChatAgents } from '@/lib/chat-agents'
import type { HostId } from '@/session-store'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// A step's agent hitting its usage limit (docs/specs/workflow-usage-limits.md): the run waiting on
// the reset shows an hourglass and the time it resumes; a step that went on on the fallback agent
// shows the two agents. The policy itself is picked with UsageLimitPolicyField.

/** "15:42" today, "12/3 15:42" on another day. */
export function resumeTime(at: number, now = Date.now()): string {
  const when = new Date(at)
  const time = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return when.toDateString() === new Date(now).toDateString() ? time : `${when.toLocaleDateString([], { month: 'numeric', day: 'numeric' })} ${time}`
}

/** The run waits for a usage limit to reset: an hourglass and when it resumes, in place of its status. */
export function RunLimitMark({ run, className }: { run: WorkflowRun; className?: string }) {
  const limit = run.status === 'running' ? run.usageLimit : null
  if (!limit) return null
  const label = t('{agent} usage limit · resumes {time}', { agent: chatAgentLabel(limit.agent), time: new Date(limit.resumeAt).toLocaleString() })
  return (
    <span
      className={cn('inline-flex shrink-0 items-center gap-1 text-xs font-medium text-status-warning tabular-nums', className)}
      title={label}
      aria-label={label}
      data-run-usage-limit={limit.agent}
    >
      <Hourglass className="size-3.5" />
      {resumeTime(limit.resumeAt)}
    </span>
  )
}

/** What a usage limit did to a step: the two agents when it switched, an hourglass when it was cut short. */
export function StepLimitMark({ step }: { step: WorkflowRunStep }) {
  if (step.fallback) {
    const label = t('{from} hit its usage limit; {to} took over', { from: chatAgentLabel(step.fallback.from), to: chatAgentLabel(step.fallback.to) })
    return (
      <span className="inline-flex shrink-0 items-center gap-0.5 align-middle" title={label} aria-label={label} data-step-fallback={step.fallback.to}>
        <TuiAgentIcon agent={step.fallback.from} size={11} />
        <ArrowRight className="size-2.5 opacity-60" />
        <TuiAgentIcon agent={step.fallback.to} size={11} />
      </span>
    )
  }
  if (!step.limit) return null
  const label = t('{agent} hit its usage limit', { agent: chatAgentLabel(step.limit.agent) })
  return (
    <span className="inline-flex shrink-0 items-center align-middle text-status-warning" title={label} aria-label={label} data-step-limit={step.limit.agent}>
      <Hourglass className="size-3" />
    </span>
  )
}

const ACTION_LABELS: Record<WorkflowUsageLimitAction, string> = {
  wait: t('Wait and resume'),
  switch: t('Switch agent'),
  stop: t('Stop the run'),
  skip: t('Skip the step')
}

const HOST_DEFAULT = 'host-default'

/**
 * The usage-limit policy: an action, and for Switch the fallback agent and model. `allowDefault`
 * offers "Host default" (a workflow's own setting), which is `undefined`.
 */
export function UsageLimitPolicyField({
  hostId,
  value,
  onChange,
  allowDefault
}: {
  hostId: HostId
  value: WorkflowUsageLimitPolicy | undefined
  onChange: (value: WorkflowUsageLimitPolicy | undefined) => void
  allowDefault: boolean
}) {
  const { agents } = useChatAgents(hostId)
  const action = value?.action ?? (allowDefault ? HOST_DEFAULT : 'wait')
  const ready = agents.filter((a) => a.status === 'ready' && !isGuardedChatAgent(a.id)).map((a) => a.id)
  const fallback = value?.fallback?.agent
  const choices: ChatAgentId[] = [...new Set<ChatAgentId>(['claude', ...ready, ...(fallback ? [fallback] : [])])]
  return (
    <div className="space-y-1.5" data-usage-limit-policy={action}>
      <Select
        value={action}
        onValueChange={(v) => {
          if (v === HOST_DEFAULT) onChange(undefined)
          else if (v === 'switch') onChange({ action: 'switch', fallback: value?.fallback ?? { agent: choices.find((id) => id !== 'claude') ?? 'codex' } })
          else onChange({ action: v as WorkflowUsageLimitAction })
        }}
      >
        <SelectTrigger size="sm" className="h-8 w-full text-xs" aria-label={t('On usage limit')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {allowDefault && <SelectItem value={HOST_DEFAULT}>{t('Host default')}</SelectItem>}
          {(Object.keys(ACTION_LABELS) as WorkflowUsageLimitAction[]).map((id) => (
            <SelectItem key={id} value={id}>
              {ACTION_LABELS[id]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value?.action === 'switch' && (
        <div className="flex items-center gap-1.5" data-usage-limit-fallback={fallback}>
          <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
          <Select
            value={fallback ?? ''}
            onValueChange={(v) => isChatAgentId(v) && onChange({ action: 'switch', fallback: { agent: v } })}
          >
            <SelectTrigger size="sm" className="h-8 min-w-0 flex-1 text-xs" aria-label={t('Fallback agent')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {choices.map((id) => (
                <SelectItem key={id} value={id}>
                  <TuiAgentIcon agent={id} size={14} />
                  {chatAgentLabel(id)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={value.fallback?.model ?? ''}
            placeholder={t('Model')}
            aria-label={t('Fallback model')}
            className="h-8 w-28 text-xs"
            onChange={(e) => {
              const model = e.target.value
              onChange({ action: 'switch', fallback: { agent: fallback ?? 'codex', ...(model ? { model } : {}) } })
            }}
          />
        </div>
      )}
    </div>
  )
}
