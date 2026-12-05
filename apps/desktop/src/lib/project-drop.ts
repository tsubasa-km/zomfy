import { projectOfThreadIn, type ThreadRecord } from '@/features/threads'
import { activityOf } from '@/lib/chat-list'

// docs/specs/project-drag-to-panes.md: a project card dropped on a pane shows the project's tab set
// there, through its most recent live thread.

/** A project as set up on one host. */
export interface ProjectOnHost {
  hostId: string
  projectId: string
}

/**
 * The thread a dropped project opens: its most recent live top-level thread (not archived, not a
 * side chat, not under another chat), on any of the hosts it is set up on; null when it has none.
 */
export function latestProjectThread(
  sessions: readonly ThreadRecord[],
  workspaces: readonly { id: string; hostId: string; projectId: string | null }[],
  members: readonly ProjectOnHost[]
): ThreadRecord | null {
  const inProject = (s: ThreadRecord) => {
    const project = projectOfThreadIn(s, workspaces)
    return project !== null && members.some((m) => m.hostId === project.hostId && m.projectId === project.projectId)
  }
  let latest: ThreadRecord | null = null
  for (const s of sessions) {
    if (s.archived || s.sideOf || s.parentId || !inProject(s)) continue
    if (!latest || activityOf(s) > activityOf(latest)) latest = s
  }
  return latest
}
