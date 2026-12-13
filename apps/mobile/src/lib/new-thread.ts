// Starting a thread from the phone (docs/specs/mobile/catch-up-2026-12.md, change 8), as the
// desktop's New thread does (docs/specs/agent-default-models.md, codex-fast-mode.md,
// project-thread-defaults.md): the agents this host can run, the model each offers (Claude's and
// Codex's from the project's thread catalog, with efforts and Fast mode; the others' from their
// probed list), the project's defaults preselected, and where the thread starts. No React Native
// imports, so it is tested with bun.

import { suggestFolderNameAmong, type ChatAgentInfo, type Folder, type Project, type ProjectThreadAgent, type ProjectThreadCatalog, type ThreadModelOptions } from '@zomfy/protocol'

export interface Choice {
  value: string
  name: string
}

/** The agents a thread can start with on this host: the ready ones, Claude first. */
export function startableAgents(agents: readonly ChatAgentInfo[]): ChatAgentInfo[] {
  return agents.filter((a) => a.status === 'ready').sort((a, b) => Number(b.id === 'claude') - Number(a.id === 'claude'))
}

/** Claude and Codex read their choices from the project's thread catalog. */
export const catalogAgent = (agent: string): ProjectThreadAgent | null => (agent === 'claude' || agent === 'codex' ? agent : null)

/** The models to offer: the catalog's for Claude and Codex, else the agent's probed list. */
export function modelChoices(agent: ChatAgentInfo | undefined, catalog: ProjectThreadCatalog | null): Choice[] {
  if (agent && catalogAgent(agent.id)) return catalog?.models ?? []
  return (agent?.models ?? []).map((m) => ({ value: m.id, name: m.name }))
}

/**
 * What the picker starts on: the project's defaults for Claude and Codex, the host's default model
 * for the others; null fields follow the agent's own default.
 */
export function initialPick(agent: ChatAgentInfo | undefined, project: Pick<Project, 'threadDefaults'> | null): ThreadModelOptions {
  const none: ThreadModelOptions = { model: null, effort: null, fastMode: null }
  if (!agent) return none
  const own = catalogAgent(agent.id)
  if (own) return { ...none, ...project?.threadDefaults?.[own] }
  return { ...none, model: agent.defaultModel ?? null }
}

/** Efforts and Fast mode exist only for a catalog agent's model. */
export function extras(catalog: ProjectThreadCatalog | null): { efforts: Choice[]; fast: boolean } {
  return { efforts: catalog?.efforts ?? [], fast: (catalog?.fastModes ?? []).some((m) => m.value === 'on') }
}

/** The thread options to send: none when the person changed nothing, so the host applies its defaults. */
export function threadOptionsFor(pick: ThreadModelOptions, touched: boolean): ThreadModelOptions | undefined {
  return touched ? pick : undefined
}

/**
 * Where a project's new thread starts, as on the desktop: a worktree of its own in a git project
 * (unless the project keeps new threads in its main checkout), else its main checkout.
 */
export function startPlace(project: Pick<Project, 'id' | 'kind' | 'newThreadWorktrees'>, folders: readonly Folder[]): { worktree: true } | { folderId: string } | null {
  if (project.kind === 'git' && project.newThreadWorktrees !== false) return { worktree: true }
  const primary = folders.find((f) => f.projectId === project.id && f.isPrimary)
  return primary ? { folderId: primary.id } : null
}

/**
 * A new worktree's name, by the desktop's rule (packages/protocol folder-names.ts): an unused sea
 * creature among the folders of every host the phone sees.
 */
export function worktreeName(folders: readonly { path: string; name: string }[], random: () => number = Math.random): string {
  return suggestFolderNameAmong(folders, random)
}
