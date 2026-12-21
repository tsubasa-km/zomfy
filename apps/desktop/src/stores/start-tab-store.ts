import type { ChatAgentId } from '@zomfy/protocol'
import type { ProjectRef } from '@/features/projects'
import { readStored, writeStored } from '@/shared/persistence'
import { createExternalStore } from './external-store'

// The New thread tabs (docs/specs/project-panes.md, "The New thread tab"): at most one per pane, each with
// where its thread starts: a folder the person came from, else a project (a worktree of its own for a git
// project), else a scratch folder (No project). Shared by every window through storage, as the layouts are.

export interface StartTab {
  /** The folder the thread starts in; null to start in the project, or in a scratch folder. */
  folderId: string | null
  /** The project it starts in; null for a quick thread. */
  project: ProjectRef | null
  /**
   * The agent this tab's thread starts with, when the tab was opened for one (an agent's entry in the
   * "+" menu); absent: the New thread pick, else the Settings default (stores/new-thread-store).
   */
  agent?: ChatAgentId
}

const STORAGE_KEY = 'zomfy.start-tabs.v1'
const PREFIX = 'start:'

/** Whether a tab id is a New thread tab's. */
export const isStartTab = (id: string | null | undefined): id is string => typeof id === 'string' && id.startsWith(PREFIX)

export const newStartTabId = (): string => `${PREFIX}${crypto.randomUUID()}`

/** Set while another window's save is applied here, which is not saved again. */
let fromElsewhere = false

const store = createExternalStore<Record<string, StartTab>>(readStored(STORAGE_KEY, {}), (state) => {
  if (!fromElsewhere) writeStored(STORAGE_KEY, state)
})

export function getStartTabs(): Record<string, StartTab> {
  return store.get()
}

export function useStartTabs(): Record<string, StartTab> {
  return store.use((s) => s)
}

export function useStartTab(id: string): StartTab | undefined {
  return store.use((s) => s[id])
}

/** Adds a New thread tab, or changes where one starts; `agent: undefined` drops its agent. */
export function setStartTab(id: string, change: Partial<StartTab>): void {
  store.update((s) => {
    const { agent, ...rest } = { ...(s[id] ?? { folderId: null, project: null }), ...change }
    return { ...s, [id]: agent ? { ...rest, agent } : rest }
  })
}

export function removeStartTab(id: string): void {
  store.update((s) => {
    if (!s[id]) return s
    const { [id]: _gone, ...rest } = s
    return rest
  })
}

/** Takes the other windows' saves as they land. Started with the window (main.tsx). */
export function watchStartTabSaves(): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return
    fromElsewhere = true
    try {
      store.set(readStored(STORAGE_KEY, {}))
    } finally {
      fromElsewhere = false
    }
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}
