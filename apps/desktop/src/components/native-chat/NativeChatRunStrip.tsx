import { useEffect } from 'react'
import { runResumable } from '@zomfy/protocol'
import type { WorkflowHomeOf } from '@/lib/workflow-home'
import { loadWorkflowRuns, useWorkflowRuns } from '@/stores/workflow-runs-store'
import { t } from '@/i18n/i18n'
import { RunMentionChip } from './NativeChatWorkflowMentions'
import { ComputerUseChip } from '@/features/computer-use'

// What this chat has going, just above its composer in a fixed place: its computer use first
// (docs/specs/computer-use.md), then the runs it started that still need it: live ones, and ones a
// restart or an error cut short that can be resumed. A waiting run's dot is the question colour, so
// which run waits for the person is seen without reading (docs/specs/workflows-in-chat.md).

export function NativeChatRunStrip({ sessionId, home }: { sessionId: string; home: WorkflowHomeOf | null }) {
  const runs = useWorkflowRuns(home?.hostId ?? '', home?.projectId ?? '')
  useEffect(() => {
    if (home) void loadWorkflowRuns(home.hostId, home.projectId).catch(() => undefined)
  }, [home?.hostId, home?.projectId])
  const mine = runs.filter(
    (r) => r.originSessionId === sessionId && (r.status === 'running' || r.status === 'waiting' || (r.interrupted === true && runResumable(r)))
  )
  // Oldest first, so a run keeps its place as others start.
  const ordered = home ? [...mine].sort((a, b) => a.createdAt - b.createdAt) : []
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs empty:hidden" role="list" aria-label={t('Workflow runs of this chat')} data-chat-run-strip>
      <ComputerUseChip sessionId={sessionId} />
      {home && ordered.map((run) => (
        <span role="listitem" key={run.id} className="min-w-0">
          <RunMentionChip mention={{ label: run.workflow.name, sourceId: run.id }} home={home} />
        </span>
      ))}
    </div>
  )
}
