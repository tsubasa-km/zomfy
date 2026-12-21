import { projectOfThread, type ThreadRecord } from '@/features/threads'
import type { ProjectRef } from '@/features/projects'
import { activityOf } from '@/lib/chat-list'

// The threads the "+" quick pick's Threads branch offers (docs/specs/new-tab-menu-and-pins.md, "Opening a
// thread of the project"): the project's threads that can be a tab, most recent first.

/**
 * `project`'s threads on any of its hosts (`same` says whether two refs are one project), latest first;
 * archived threads, side chats and workflow-step and bot chats are left out, as the sidebar leaves them.
 */
export function projectThreadsToOpen(
  threads: readonly ThreadRecord[],
  project: ProjectRef,
  same: (a: ProjectRef, b: ProjectRef) => boolean
): ThreadRecord[] {
  return threads
    .filter((thread) => {
      if (thread.archived || thread.sideOf || thread.origin || thread.role === 'manager') return false
      const own = projectOfThread(thread)
      return own !== null && same(own, project)
    })
    .sort((a, b) => activityOf(b) - activityOf(a))
}
