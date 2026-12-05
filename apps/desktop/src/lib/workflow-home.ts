import { allProjects, allWorkspaces } from '@/session-store'
import type { HostId } from '@/daemon/hosts'
import { listedProject, type ProjectRef } from '@/features/projects'
import { placeOfThread, projectOfThread, type ThreadRecord } from '@/features/threads'
import { mainLocationOf } from '@/stores/project-catalog-store'
import { projectLabel } from '@/components/sidebar/workspace-visibility'
import { openWorkflows } from '@/stores/workflows-store'

// Where a chat's workflows and runs live: its project's main member, which may be on another host
// (workflows are saved there). docs/specs/workflows-in-chat.md

export interface WorkflowHomeOf {
  hostId: HostId
  projectId: string
  projectName: string
}

/** The workflow home of a project; null for No project or a project its host does not list. */
export function workflowHomeOfProject(ref: ProjectRef | null): WorkflowHomeOf | null {
  const project = listedProject(ref, allProjects())
  if (!project) return null
  const main = mainLocationOf({ hostId: project.hostId, projectId: project.id })
  return { hostId: main.hostId, projectId: main.projectId, projectName: projectLabel(project) }
}

/** Where a thread's workflows live: its project's home; in No project, its own host with no project. */
export function workflowHomeOfThread(thread: ThreadRecord): { hostId: HostId; projectId: string | null; projectName: string } {
  const home = workflowHomeOfProject(projectOfThread(thread))
  return { hostId: home?.hostId ?? placeOfThread(thread).hostId, projectId: home?.projectId ?? null, projectName: home?.projectName ?? '' }
}

/** The workflow home of the project a workspace belongs to; null for a workspace in no project. */
export function workflowHomeOfWorkspace(workspaceId: string | null): WorkflowHomeOf | null {
  if (!workspaceId) return null
  const workspace = allWorkspaces().find((w) => w.id === workspaceId)
  return workflowHomeOfProject(workspace?.projectId ? { hostId: workspace.hostId, projectId: workspace.projectId } : null)
}

/** The Workflows page of the chat's project, on the mentioned workflow or run. */
export function openWorkflowMention(mention: { kind: string; sourceId?: string }, workspaceId: string | null): void {
  const home = workflowHomeOfWorkspace(workspaceId)
  if (!home || !mention.sourceId) return
  openWorkflows({ ...home, ...(mention.kind === 'run' ? { runId: mention.sourceId } : { workflowId: mention.sourceId }) })
}
