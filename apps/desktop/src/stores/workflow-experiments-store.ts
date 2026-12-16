import { HARNESS_METHODS, type WorkflowExperiment } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'
import { createExternalStore } from './external-store'

// Flow comparisons this window has seen, kept live by each host's workflowExperimentChanged broadcast.

export type HostedWorkflowExperiment = WorkflowExperiment & { hostId: HostAddress }

const store = createExternalStore<Record<string, HostedWorkflowExperiment>>({})

export function upsertWorkflowExperiment(hostId: HostAddress, experiment: WorkflowExperiment): void {
  store.update((all) => ({ ...all, [experiment.id]: { ...experiment, hostId } }))
}

export async function loadWorkflowExperiments(hostId: HostAddress, projectId: string): Promise<void> {
  const list = await harnessRequest(HARNESS_METHODS.workflowExperimentsList, { projectId }, hostId)
  store.update((all) => {
    const next = { ...all }
    for (const experiment of list) next[experiment.id] = { ...experiment, hostId }
    return next
  })
}

/** The project's comparisons as the host now has them (after one was deleted). */
export function setProjectExperiments(hostId: HostAddress, projectId: string, list: WorkflowExperiment[]): void {
  store.update((all) => {
    const next = Object.fromEntries(Object.entries(all).filter(([, e]) => !(e.hostId === hostId && e.projectId === projectId)))
    for (const experiment of list) next[experiment.id] = { ...experiment, hostId }
    return next
  })
}

/** A project's comparisons, newest first. */
export function useWorkflowExperiments(hostId: HostAddress, projectId: string): HostedWorkflowExperiment[] {
  const all = store.use((experiments) => experiments)
  return Object.values(all)
    .filter((e) => e.hostId === hostId && e.projectId === projectId)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function useWorkflowExperiment(id: string | null): HostedWorkflowExperiment | null {
  return store.use((experiments) => (id ? (experiments[id] ?? null) : null))
}
