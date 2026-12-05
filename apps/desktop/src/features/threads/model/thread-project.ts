import type { ProjectRef } from '@/features/projects'
import type { ThreadRecord } from './types'

/** A folder as a host lists it: enough to find its project. */
type Folder = { id: string; hostId: string; projectId: string | null }

/**
 * The project a thread belongs to (docs/refactor/plan/thread-place.md, E2): the host project its record
 * states, on its host; null for No project. A record from a daemon older than E1 states none, and its
 * folder's project is used instead, as before; that fallback goes at step C1.
 */
export function projectOfThreadIn(thread: Pick<ThreadRecord, 'hostId' | 'workspaceId' | 'projectId'>, folders: readonly Folder[]): ProjectRef | null {
  const projectId =
    thread.projectId !== undefined
      ? thread.projectId
      : (folders.find((f) => f.id === thread.workspaceId && f.hostId === thread.hostId)?.projectId ?? null)
  return projectId === null ? null : { hostId: thread.hostId, projectId }
}
