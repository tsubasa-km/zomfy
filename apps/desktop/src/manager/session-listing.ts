// The Manager's reads of what this window knows: hosts, projects and their folders, threads and their
// status (list_hosts, list_workspaces, list_sessions), split out of manager-tool-runner.ts.

import type { ManagedSessionStatus } from '@zomfy/protocol'
import { allProjects, allWorkspaces, floatingWorkspaceId, getState } from '@/session-store'
import type { HostId } from '@/daemon/hosts'
import { getThreads, getTranscript, isThreadInFolder, placeOfThread, projectOfThread, workspaceStatus, type ThreadItem, type ThreadRecord } from '@/features/threads'
import { listedProject } from '@/features/projects'
import { catalogEntryOf } from '@/stores/project-catalog-store'
import { projectLabel } from '@/components/sidebar/workspace-visibility'
import { optString } from './tool-args'

export function hostConnected(hostId: HostId): boolean {
  return getState().hosts[hostId]?.connection.kind === 'connected'
}

export function statusOf(session: ThreadRecord): ManagedSessionStatus {
  return hostConnected(placeOfThread(session).hostId) ? session.status : 'unverifiable'
}

export function listHosts(): unknown {
  return Object.values(getState().hosts).map((h) => ({
    hostId: h.id,
    label: h.label,
    connection: h.connection.kind,
    ...(h.connection.kind === 'offline'
      ? { reason: h.connection.reason, daemon: h.connection.daemon ?? 'unverifiable' }
      : {})
  }))
}

export function listWorkspaces(hostId?: string): unknown {
  const threads = getThreads()
  const workspaces = allWorkspaces().filter((w) => !hostId || w.hostId === hostId)
  const floating = floatingWorkspaceId()
  const describe = (w: (typeof workspaces)[number]) => {
    const sessions = threads.filter((s) => isThreadInFolder(s, w.id))
    return {
      workspaceId: w.id,
      name: w.displayName ?? w.name,
      path: w.path,
      branch: w.branch,
      isPrimary: w.isPrimary,
      // A thread's folder of repositories: each one's place, and whether it is a worktree, checkout or read-only link.
      ...(w.layout ? { layout: { root: w.layout.root, repos: w.layout.repos.map((r) => ({ repo: r.path, folder: r.folder, mode: r.mode, branch: r.branch })) } } : {}),
      sessions: sessions.length,
      status: hostConnected(w.hostId) ? workspaceStatus(sessions) : 'unverifiable'
    }
  }
  return {
    projects: allProjects()
      .filter((p) => !hostId || p.hostId === hostId)
      .map((p) => ({
        projectId: p.id,
        hostId: p.hostId,
        name: projectLabel(p),
        kind: p.kind,
        path: p.path,
        ...(p.repos?.length ? { repos: ['.', ...p.repos.map((r) => r.path)], startRepo: p.startRepo ?? '.' } : {}),
        // The same project on other hosts (Add Workspace on Another Host); its workspaces are this project's too.
        linkedWith: catalogEntryOf({ hostId: p.hostId, projectId: p.id })
          .locations.filter((m) => m.hostId !== p.hostId || m.projectId !== p.id),
        workspaces: workspaces.filter((w) => w.projectId === p.id && w.hostId === p.hostId).map(describe)
      })),
    floatingWorkspace: workspaces.filter((w) => w.id === floating).map(describe)[0] ?? null
  }
}

export function sessionSummary(s: ThreadRecord, callerSessionId: string): Record<string, unknown> {
  const state = getState()
  const workspace = allWorkspaces().find((w) => w.id === placeOfThread(s).folderId)
  const project = listedProject(projectOfThread(s), allProjects())
  return {
    sessionId: s.id,
    title: s.title,
    agent: s.agent ?? 'claude',
    ...(s.role ? { role: s.role } : {}),
    hostId: placeOfThread(s).hostId,
    workspaceId: placeOfThread(s).folderId,
    workspace: workspace ? (workspace.displayName ?? workspace.name) : null,
    project: project ? projectLabel(project) : null,
    status: statusOf(s),
    ...(s.turnStartedAt ? { workingForSeconds: Math.round((Date.now() - s.turnStartedAt) / 1000) } : {}),
    unseenResult: Boolean(state.unread[s.id]),
    pendingApprovals: pendingApprovalsOf(getTranscript(s.id)).length,
    ...(s.id === callerSessionId ? { isYou: true } : {})
  }
}

export function listSessions(args: Record<string, unknown>, callerSessionId: string): unknown {
  const hostId = optString(args, 'hostId')
  const workspaceId = optString(args, 'workspaceId')
  const status = optString(args, 'status')
  return getThreads().filter((s) => (!hostId || placeOfThread(s).hostId === hostId) && (!workspaceId || isThreadInFolder(s, workspaceId)))
    .filter((s) => !status || statusOf(s) === status)
    .map((s) => sessionSummary(s, callerSessionId))
}

export function pendingApprovalsOf(items: ThreadItem[]): Extract<ThreadItem, { kind: 'permission' }>[] {
  return items.filter((i): i is Extract<ThreadItem, { kind: 'permission' }> => i.kind === 'permission' && !i.chosen)
}
