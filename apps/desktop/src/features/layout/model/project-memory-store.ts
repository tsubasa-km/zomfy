import type { ProjectRef } from '@/features/projects'
import { createExternalStore } from '@/stores/external-store'
import { readStored, writeStored } from '@/shared/persistence'
import type { RememberedTabs } from './types'

// Each project's last pane's tabs (docs/specs/project-panes.md, "A project remembers its tabs"; plan leaf
// P6b): opening a project in a pane that has none of its tabs brings them back. One entry per project; the
// pane that changed last wins. Filled by the saved-layout migration and, from leaf P6c on, when a pane
// leaves a project; saved across restarts (shared/persistence). Projects are compared through the
// catalog by the caller (`same`, features/projects' sameProject), as two refs may name one project.

type Same = (a: ProjectRef | null, b: ProjectRef | null) => boolean

const STORAGE_KEY = 'zomfy.project-memory.v1'

const store = createExternalStore<readonly RememberedTabs[]>(readStored<RememberedTabs[]>(STORAGE_KEY, []), (all) => writeStored(STORAGE_KEY, all))

export function getProjectMemory(): readonly RememberedTabs[] {
  return store.get()
}

/** What `project` remembers, or null. */
export function recallProjectTabs(project: ProjectRef | null, same: Same): RememberedTabs | null {
  return store.get().find((entry) => same(entry.project, project)) ?? null
}

/** Every tab some project remembers: they are in no pane until their project brings them back. */
export function useRememberedTabIds(): string {
  return store.use((all) => all.flatMap((entry) => entry.tabOrder).join(' '))
}

/** What `project` remembers, taken out of the memory (its tabs are going back into a pane). */
export function takeRememberedTabs(project: ProjectRef | null, same: Same): RememberedTabs | null {
  const entry = recallProjectTabs(project, same)
  if (entry) store.update((all) => all.filter((other) => other !== entry))
  return entry
}

/**
 * `entry` becomes its project's memory (`keep`: unless it has one already); no tabs leave it empty.
 */
export function rememberProjectTabs(entry: RememberedTabs, same: Same, keep = false): void {
  store.update((all) => {
    if (keep && all.some((other) => same(other.project, entry.project))) return all
    const rest = all.filter((other) => !same(other.project, entry.project))
    return entry.tabOrder.length > 0 ? [...rest, entry] : rest
  })
}

/** Tabs that are gone (their thread, terminal or file closed) leave every memory; an emptied one goes. */
export function forgetRememberedTabs(ids: ReadonlySet<string>): void {
  store.update((all) => {
    if (!all.some((entry) => entry.tabOrder.some((id) => ids.has(id)))) return all
    return all.flatMap((entry) => {
      const tabOrder = entry.tabOrder.filter((id) => !ids.has(id))
      if (tabOrder.length === 0) return []
      const activeTabId = entry.activeTabId !== null && !ids.has(entry.activeTabId) ? entry.activeTabId : (tabOrder[0] ?? null)
      return [{ ...entry, tabOrder, activeTabId }]
    })
  })
}

/** The memory as saved or migrated, replacing what the window had. */
export function restoreProjectMemory(entries: readonly RememberedTabs[]): void {
  store.set(entries)
}
