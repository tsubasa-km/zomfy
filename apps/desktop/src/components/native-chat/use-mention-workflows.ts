import { useEffect, useMemo, useState } from 'react'
import { HARNESS_METHODS } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'
import { loadWorkflowRuns, useWorkflowRuns } from '@/stores/workflow-runs-store'
import type { MentionRun, MentionWorkflow } from './composer-menu-items'

// The workflows and runs the `@` menu offers: the chat's project's (docs/specs/workflows-in-chat.md).
// Read when the menu opens; runs stay live through the run store.

const workflowsByProject = new Map<string, MentionWorkflow[]>()

export function useMentionWorkflows(
  home: { hostId: HostAddress; projectId: string | null } | null,
  active: boolean
): { workflows: MentionWorkflow[]; runs: MentionRun[] } {
  const key = home?.projectId ? `${home.hostId}:${home.projectId}` : null
  const [workflows, setWorkflows] = useState<MentionWorkflow[]>(() => (key ? (workflowsByProject.get(key) ?? []) : []))
  const runs = useWorkflowRuns(home?.hostId ?? '', home?.projectId ?? '')

  useEffect(() => {
    if (!active || !home?.projectId || !key) return
    let live = true
    void harnessRequest(HARNESS_METHODS.workflowsList, { projectId: home.projectId }, home.hostId)
      .then((list) => {
        const rows = list.map((w) => ({ id: w.id, name: w.name }))
        workflowsByProject.set(key, rows)
        if (live) setWorkflows(rows)
      })
      .catch(() => undefined)
    void loadWorkflowRuns(home.hostId, home.projectId).catch(() => undefined)
    return () => {
      live = false
    }
  }, [active, key, home?.hostId, home?.projectId])

  const fresh = runs.map((r) => ({
    id: r.id,
    workflowName: r.workflow.name,
    status: r.status,
    step: r.status === 'running' || r.status === 'waiting' ? (r.workflow.nodes.find((n) => n.id === r.currentNodeId)?.label ?? null) : null,
    createdAt: r.createdAt
  }))
  // The same rows while nothing in them changed, so the menu is not worked out again on every render.
  const signature = fresh.map((r) => `${r.id}:${r.status}:${r.step ?? ''}`).join('|')
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- SAFETY: `signature` stands for `fresh`.
  const rows = useMemo(() => fresh, [signature])
  return useMemo(() => ({ workflows: key ? workflows : [], runs: key ? rows : [] }), [key, workflows, rows])
}
