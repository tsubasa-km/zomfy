import { useEffect, useRef, useState } from 'react'
import { Workflow as WorkflowIcon } from 'lucide-react'
import type { WorkflowRunStatus } from '@zomfy/protocol'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { linkScope } from '@/lib/link-targets'
import { openWorkflowMention, workflowHomeOfWorkspace, type WorkflowHomeOf } from '@/lib/workflow-home'
import { MENTION_TITLE, type ChatMention } from '@/lib/chat-mentions'
import { loadWorkflowRuns, useWorkflowRun } from '@/stores/workflow-runs-store'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'
import { NativeChatWorkflowRunCard } from './NativeChatWorkflowRunCard'

// Workflow and run mentions as chips (docs/specs/workflows-in-chat.md): a run's chip carries its
// state as a dot, live, and opens the run's card beside it; a workflow's opens the Workflows page.

const STATE_LABEL: Record<WorkflowRunStatus, string> = {
  running: t('Running'),
  waiting: t('Waiting for you'),
  done: t('Done'),
  failed: t('Failed'),
  stopped: t('Stopped')
}

/** A run's state as a dot: a turning ring while it runs, filled colours for waiting, done and failed, a still ring for stopped or unknown. */
export function RunStateDot({ status, className }: { status: WorkflowRunStatus | null; className?: string }) {
  return (
    <span
      aria-hidden
      data-run-state={status ?? 'unknown'}
      className={cn(
        'inline-block size-[0.6em] shrink-0 rounded-full',
        status === 'running' && 'animate-spin border-[1.5px] border-chat-foreground-faint border-t-transparent',
        status === 'waiting' && 'bg-agent-question ring-2 ring-agent-question/30',
        status === 'done' && 'bg-status-success',
        status === 'failed' && 'bg-destructive',
        (status === 'stopped' || status === null) && 'border-[1.5px] border-chat-foreground-faint',
        className
      )}
    />
  )
}

/** The chat's workflow home, read from the chat view around `element` once it is mounted. */
function useHomeAround(ref: React.RefObject<HTMLElement | null>, given: WorkflowHomeOf | null): WorkflowHomeOf | null {
  const [home, setHome] = useState<WorkflowHomeOf | null>(given)
  useEffect(() => {
    if (!given) setHome(workflowHomeOfWorkspace(linkScope(ref.current).workspaceId))
  }, [ref, given])
  return given ?? home
}

/** `home`: the chat's workflow home when the caller knows it; else it is read from the chat view around the chip. */
export function RunMentionChip({ mention, home: given = null }: { mention: Pick<ChatMention, 'label' | 'sourceId'>; home?: WorkflowHomeOf | null }) {
  const runId = mention.sourceId ?? null
  const run = useWorkflowRun(runId)
  const ref = useRef<HTMLSpanElement>(null)
  const home = useHomeAround(ref, given)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    // A run this window has not seen yet: the chat's project's runs bring it, and keep it live.
    if (!run && home) void loadWorkflowRuns(home.hostId, home.projectId).catch(() => undefined)
  }, [run, home])
  const status = run?.status ?? null
  const label = status ? `${MENTION_TITLE.run}: ${STATE_LABEL[status]}` : MENTION_TITLE.run
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <span
          ref={ref}
          role="button"
          tabIndex={0}
          className="chat-mention-chip"
          data-mention-kind="run"
          data-run-mention={runId ?? ''}
          aria-label={`${label} · ${mention.label}`}
          title={label}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            setOpen((o) => !o)
          }}
        >
          <RunStateDot status={status} />
          <span>{mention.label}</span>
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[26rem] max-w-[90vw] p-0" data-run-mention-card={runId ?? ''}>
        {runId ? (
          <NativeChatWorkflowRunCard
            runId={runId}
            hostId={run?.hostId ?? home?.hostId ?? 'local'}
            projectId={run?.projectId ?? home?.projectId ?? null}
            projectName={home?.projectName ?? ''}
            className="border-0"
          />
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

export function WorkflowMentionChip({ mention }: { mention: ChatMention }) {
  const ref = useRef<HTMLSpanElement>(null)
  return (
    <span
      ref={ref}
      role="button"
      tabIndex={0}
      className="chat-mention-chip"
      data-mention-kind="workflow"
      title={t('{kind}: click to open', { kind: MENTION_TITLE.workflow })}
      onClick={() => openWorkflowMention(mention, linkScope(ref.current).workspaceId)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        event.currentTarget.click()
      }}
    >
      <WorkflowIcon className="size-3" />
      <span>{mention.label}</span>
    </span>
  )
}
