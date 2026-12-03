import { useEffect } from 'react'
import { runResumable } from '@zomfy/protocol'
import type { WorkflowHomeOf } from '@/lib/workflow-home'
import { loadWorkflowRuns, useWorkflowRuns } from '@/stores/workflow-runs-store'
import { t } from '@/i18n/i18n'
import { RunMentionChip } from './NativeChatWorkflowMentions'

// The runs this chat started that still need it, just above its composer in a fixed place: live
// ones, and ones a restart or an error cut short that can be resumed. A waiting run's dot is the
// question colour, so which run waits for the person is seen without reading
// (docs/specs/workflows-in-chat.md).

export function NativeChatRunStrip({ sessionId, home }: { sessionId: string; home: WorkflowHomeOf | null }) {
  const runs = useWorkflowRuns(home?.hostId ?? '', home?.projectId ?? '')
  useEffect(() => {
    if (home) void loadWorkflowRuns(home.hostId, home.projectId).catch(() => undefined)
  }, [home?.hostId, home?.projectId])
  const mine = runs.filter(
    (r) => r.originSessionId === sessionId && (r.status === 'running' || r.status === 'waiting' || (r.interrupted === true && runResumable(r)))
  )
  if (!home || mine.length === 0) return null
  // Oldest first, so a run keeps its place as others start.
  const ordered = [...mine].sort((a, b) => a.createdAt - b.createdAt)
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs" role="list" aria-label={t('Workflow runs of this chat')} data-chat-run-strip>
      {ordered.map((run) => (
        <span role="listitem" key={run.id} className="min-w-0">
          <RunMentionChip mention={{ label: run.workflow.name, sourceId: run.id }} home={home} />
        </span>
      ))}
    </div>
  )
}
