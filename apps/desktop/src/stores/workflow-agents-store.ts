import { useEffect } from 'react'
import { HARNESS_METHODS, type WorkflowAgentProfile } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'
import { createExternalStore } from './external-store'

// The agents workflow steps use, defined once per host (its daemon keeps them for every project).

const byHost = createExternalStore<Record<HostAddress, WorkflowAgentProfile[]>>({})
const loading = new Map<HostAddress, Promise<void>>()

const NONE: WorkflowAgentProfile[] = []

function load(hostId: HostAddress): Promise<void> {
  const known = loading.get(hostId)
  if (known) return known
  const pending = harnessRequest(HARNESS_METHODS.workflowAgentsList, {}, hostId).then(
    (list) => byHost.update((all) => ({ ...all, [hostId]: list })),
    // Asked again the next time the editor opens.
    () => void loading.delete(hostId)
  )
  loading.set(hostId, pending)
  return pending
}

export function useWorkflowAgents(hostId: HostAddress): WorkflowAgentProfile[] {
  useEffect(() => {
    void load(hostId)
  }, [hostId])
  return byHost.use((all) => all[hostId] ?? NONE)
}

export async function saveWorkflowAgent(hostId: HostAddress, agent: WorkflowAgentProfile): Promise<void> {
  const list = await harnessRequest(HARNESS_METHODS.workflowAgentSave, { agent }, hostId)
  byHost.update((all) => ({ ...all, [hostId]: list }))
}

export async function removeWorkflowAgent(hostId: HostAddress, id: string): Promise<void> {
  const list = await harnessRequest(HARNESS_METHODS.workflowAgentRemove, { id }, hostId)
  byHost.update((all) => ({ ...all, [hostId]: list }))
}
