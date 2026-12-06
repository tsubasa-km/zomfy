import type { ProjectRef } from '@/features/projects'
import { createExternalStore } from '@/stores/external-store'
import { readStored, writeStored } from '@/shared/persistence'
import type { RememberedTabs } from './types'

// Each project's tab set (docs/specs/project-panes.md, "A project remembers its tabs"; plan leaf P6b): all
// the tabs of the pane that left it, whatever project they are from; opening the project in a pane brings
// them back. One entry per project. Filled by the saved-layout migration and when a pane leaves a project;
// saved across restarts and shared by every window (shared/persistence). Projects are compared through the
// catalog by the caller (`same`, features/projects' sameProject), as two refs may name one project.

type Same = (a: ProjectRef | null, b: ProjectRef | null) => boolean

const STORAGE_KEY = 'zomfy.project-memory.v1'

/** Set while another window's save is applied here, which is not saved again. */
let fromElsewhere = false

const store = createExternalStore<readonly RememberedTabs[]>(readStored<RememberedTabs[]>(STORAGE_KEY, []), (all) => {
  if (!fromElsewhere) writeStored(STORAGE_KEY, all)
})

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
 * `entry` joins its project's memory, before the tabs it already had (`keep`: after them), so no tab of
 * another pane of the project is lost.
 */
export function rememberProjectTabs(entry: RememberedTabs, same: Same, keep = false): void {
  store.update((all) => {
    if (entry.tabOrder.length === 0) return all
    const had = all.find((other) => same(other.project, entry.project))
    if (!had) return [...all, entry]
    const [first, then] = keep ? [had, entry] : [entry, had]
    const tabOrder = [...first.tabOrder, ...then.tabOrder.filter((id) => !first.tabOrder.includes(id))]
    return [...all.filter((other) => other !== had), { ...first, tabOrder }]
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

/** Takes the other windows' saves as they land. Started with the window (main.tsx). */
export function watchProjectMemorySaves(): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return
    fromElsewhere = true
    try {
      store.set(readStored<RememberedTabs[]>(STORAGE_KEY, []))
    } finally {
      fromElsewhere = false
    }
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}
