import type { ProjectRef } from '@/features/projects'
import type { ThreadRecord } from './types'

/**
 * The project a thread belongs to (docs/refactor/plan/thread-place.md, C1): the host project its record
 * states, on its host; null for No project. The only way to a thread's project: never work it out from
 * its folder (rule TP2).
 */
export function projectOfThread(thread: Pick<ThreadRecord, 'hostId' | 'projectId'>): ProjectRef | null {
  return thread.projectId === null ? null : { hostId: thread.hostId, projectId: thread.projectId }
}
