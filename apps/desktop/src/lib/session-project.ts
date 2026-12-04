import { allProjects, allWorkspaces, type HostedProject } from '@/session-store'
import type { ThreadRecord } from '@/features/threads'

/** The host project a session's workspace belongs to. */
export function projectOfSession(session: ThreadRecord): HostedProject | null {
  const workspace = allWorkspaces().find((w) => w.id === session.workspaceId && w.hostId === session.hostId)
  return allProjects().find((p) => p.id === workspace?.projectId && p.hostId === session.hostId) ?? null
}
