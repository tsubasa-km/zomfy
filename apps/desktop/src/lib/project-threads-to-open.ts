import { projectOfThread, type ThreadRecord } from '@/features/threads'
import type { ProjectRef } from '@/features/projects'
import { activityOf, chatTree } from '@/lib/chat-list'

// The threads the "+" quick pick's Threads branch offers (docs/specs/new-tab-menu-and-pins.md, "Opening a
// thread of the project"): the project's threads that can be a tab, most recent first. And the threads a
// project opens as tabs when a pane opens it (docs/specs/project-opens-its-threads.md).

/**
 * `project`'s threads on any of its hosts (`same` says whether two refs are one project), latest first;
 * archived threads, side chats and workflow-step and Master chats are left out, as the sidebar leaves them.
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

/** How many of its threads a project opens as tabs, besides the one that opened it (decided 2026-12-21). */
export const PROJECT_THREAD_TABS = 10

/** A pane's tabs: their order and the one in front. */
export interface TabSet {
  tabOrder: readonly string[]
  activeTabId: string | null
}

/**
 * What a pane opening `project` holds (docs/specs/project-opens-its-threads.md): the tabs it brings back
 * (`base`, its remembered set), then the project's threads that are tabs nowhere else (`elsewhere`), the top-level
 * rows of its sidebar card in the card's order (pinned first, then most recent), at most PROJECT_THREAD_TABS of
 * them plus `opener`. In front: `opener` (the thread that opened the project), else the project's most recent
 * thread among the pane's tabs, else the tab `base` had in front. No project opens no threads but `opener`.
 */
export function withProjectThreads(
  base: TabSet,
  project: ProjectRef | null,
  threads: readonly ThreadRecord[],
  same: (a: ProjectRef, b: ProjectRef) => boolean,
  { opener, elsewhere }: { opener?: string; elsewhere: (id: string) => boolean }
): { tabOrder: string[]; activeTabId: string | null } {
  const roots = project === null ? [] : chatTree(projectThreadsToOpen(threads, project, same)).map((node) => node.chat)
  const pinned = (thread: ThreadRecord) => thread.pinnedAt ?? Number.POSITIVE_INFINITY
  const card = roots.sort((a, b) => pinned(a) - pinned(b) || activityOf(b) - activityOf(a))
  const kept = new Set(base.tabOrder)
  const fresh = card.filter((thread) => !kept.has(thread.id) && (thread.id === opener || !elsewhere(thread.id)))
  const added = fresh.filter((thread, at) => at < PROJECT_THREAD_TABS || thread.id === opener).map((thread) => thread.id)
  if (opener !== undefined && !kept.has(opener) && !added.includes(opener)) added.push(opener)
  const tabOrder = [...base.tabOrder, ...added]
  const inPane = new Set(tabOrder)
  const latest = card.filter((thread) => inPane.has(thread.id)).sort((a, b) => activityOf(b) - activityOf(a))[0]
  return { tabOrder, activeTabId: opener ?? latest?.id ?? base.activeTabId }
}
