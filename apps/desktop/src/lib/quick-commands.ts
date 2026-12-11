import { useCallback, useEffect, useSyncExternalStore } from 'react'
import {
  HARNESS_METHODS,
  chatAgentLabel,
  isChatAgentId,
  isGuardedChatAgent,
  type ChatAgentInfo,
  type QuickCommand,
  type QuickCommandList,
  type QuickCommandScope,
  type RepoQuickCommand,
  type RepoQuickCommandEntry
} from '@zomfy/protocol'
import { createTerminal, harnessRequest } from '@/daemon-connection'
import type { HostId } from '@/daemon/hosts'
import { useChatAgents } from '@/lib/chat-agents'
import { t } from '@/i18n/i18n'
// Saved commands per daemon host, as Orca keeps quick commands with the host that runs them; a
// repository's own, from its `.zomfy/quick-commands.yaml`, per folder (docs/specs/repo-zomfy-folder.md).

/** A command the person can run: one of theirs or one of the repository's. */
export type RunnableQuickCommand = QuickCommand | RepoQuickCommand

/** The repository's commands file, relative to the folder it is read from. */
export const REPO_QUICK_COMMANDS_PATH = '.zomfy/quick-commands.yaml'

/** A pinned repository command: it acts on the pane's tools' folder, greyed when that folder has no such id. */
export function repoCommandPin(id: string): string {
  return `repo-command:${id}`
}

export interface RepoCommands {
  commands: RepoQuickCommand[]
  error?: QuickCommandList['repoError']
  /** The folder is in a git repository: the same answer that listed `commands`, so the two never disagree. */
  inRepository?: boolean
}

const byHost = new Map<HostId, QuickCommand[]>()
const byFolder = new Map<string, RepoCommands>()
const listeners = new Set<() => void>()
const EMPTY: QuickCommand[] = []
const NO_REPO: RepoCommands = { commands: [] }

function changed(): void {
  for (const listener of listeners) listener()
}

const folderKey = (hostId: HostId, folderId: string) => `${hostId}|${folderId}`

/** Splits a listed result into the host's own commands and the folder's repository's. */
export function splitQuickCommandList(list: QuickCommandList): { own: QuickCommand[]; repo: RepoCommands } {
  const own: QuickCommand[] = []
  const commands: RepoQuickCommand[] = []
  for (const command of list.commands) {
    if (command.source === 'repo') commands.push(command)
    else {
      const { source: _source, ...rest } = command
      own.push(rest)
    }
  }
  const repo: RepoCommands = { commands }
  if (list.repoError) repo.error = list.repoError
  if (list.inRepository !== undefined) repo.inRepository = list.inRepository
  return { own, repo }
}

/** Keeps a listed result: the host's own commands, and the folder's repository's when it was asked for. */
function apply(hostId: HostId, folderId: string | null, list: QuickCommandList): void {
  const { own, repo } = splitQuickCommandList(list)
  byHost.set(hostId, own)
  if (folderId) {
    const key = folderKey(hostId, folderId)
    // Polled: an unchanged file leaves the same object, so nothing renders again.
    if (JSON.stringify(byFolder.get(key)) !== JSON.stringify(repo)) byFolder.set(key, repo)
  }
  changed()
}

export function loadQuickCommands(hostId: HostId, folderId: string | null = null): Promise<void> {
  return harnessRequest(HARNESS_METHODS.quickCommandsList, { folderId }, hostId).then(
    (list) => apply(hostId, folderId, list),
    () => undefined
  )
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useQuickCommands(hostId: HostId): QuickCommand[] {
  const list = useSyncExternalStore(subscribe, () => byHost.get(hostId) ?? EMPTY)
  useEffect(() => {
    void loadQuickCommands(hostId)
  }, [hostId])
  return list
}

/** How often a shown folder's file is read again, so an edit shows without reopening anything. */
const REPO_POLL_MS = 4000
const watching = new Map<string, { count: number; stop: () => void }>()

/** Reads `folderId`'s file now and again while any pane shows its commands (and on window focus). */
function watchRepoCommands(hostId: HostId, folderId: string): () => void {
  const key = folderKey(hostId, folderId)
  const found = watching.get(key)
  if (found) found.count++
  else {
    const load = () => {
      if (document.visibilityState === 'visible') void loadQuickCommands(hostId, folderId)
    }
    void loadQuickCommands(hostId, folderId)
    const timer = setInterval(load, REPO_POLL_MS)
    window.addEventListener('focus', load)
    watching.set(key, {
      count: 1,
      stop: () => {
        clearInterval(timer)
        window.removeEventListener('focus', load)
      }
    })
  }
  return () => {
    const entry = watching.get(key)
    if (!entry || --entry.count > 0) return
    entry.stop()
    watching.delete(key)
  }
}

/** The person's own commands on the folder's host and the folder's repository's, kept current. */
export function useFolderQuickCommands(hostId: HostId, folderId: string | null): { own: QuickCommand[]; repo: RepoCommands } {
  const own = useSyncExternalStore(subscribe, () => byHost.get(hostId) ?? EMPTY)
  const repo = useSyncExternalStore(subscribe, () => (folderId ? (byFolder.get(folderKey(hostId, folderId)) ?? NO_REPO) : NO_REPO))
  useEffect(() => {
    if (!folderId) {
      void loadQuickCommands(hostId)
      return
    }
    return watchRepoCommands(hostId, folderId)
  }, [hostId, folderId])
  return { own, repo }
}

export async function removeQuickCommand(hostId: HostId, id: string): Promise<void> {
  apply(hostId, null, await harnessRequest(HARNESS_METHODS.quickCommandRemove, { place: 'own', id }, hostId))
}

/**
 * Where a quick command is saved (docs/specs/quick-command-destinations.md): the host's own list for
 * every project, the same list for this project, or the tools' folder's `.zomfy/quick-commands.yaml`.
 */
export type QuickCommandPlace = 'everywhere' | 'me' | 'repository'

export function placeOf(command: RunnableQuickCommand): QuickCommandPlace {
  if ('source' in command) return 'repository'
  return command.scope.type === 'global' ? 'everywhere' : 'me'
}

/** A new quick command starts in `me` in a project pane and `everywhere` in a No project pane. */
export function defaultPlace(projectId: string | null): QuickCommandPlace {
  return projectId ? 'me' : 'everywhere'
}

/**
 * The repository button, from the folder's listed repository commands: `disabled` in a No project pane
 * and outside a git repository (also before the folder's list came), `broken` when the folder's file
 * cannot be read (saving there is refused).
 */
export function repositoryPlaceState(projectId: string | null, repo: RepoCommands): 'ready' | 'broken' | 'disabled' {
  if (!projectId || !repo.inRepository) return 'disabled'
  return repo.error ? 'broken' : 'ready'
}

/** What a quick command does, wherever it is saved. */
export type QuickCommandContent = RepoQuickCommandEntry extends infer Entry ? (Entry extends unknown ? Omit<Entry, 'id'> : never) : never

export interface QuickCommandTarget {
  hostId: HostId
  /** The tools' folder: its repository's file is the `repository` place. */
  folderId: string
  projectId: string | null
}

/**
 * Saves `content` to `place`. A saved quick command (`previous`) whose place changes **moves**: it is
 * written to the new place first and removed from the old one only once that succeeded. Moving
 * between `everywhere` and `me` changes the scope of the same entry, so nothing is removed.
 */
export async function saveQuickCommandAt(
  target: QuickCommandTarget,
  place: QuickCommandPlace,
  content: QuickCommandContent,
  previous: RunnableQuickCommand | null
): Promise<void> {
  const { hostId, folderId } = target
  const from = previous ? placeOf(previous) : null
  if (place === 'repository') {
    const command: RepoQuickCommandEntry = from === 'repository' ? { ...content, id: previous!.id } : content
    apply(hostId, folderId, await harnessRequest(HARNESS_METHODS.quickCommandSave, { place: 'repo', folderId, command }, hostId))
  } else {
    if (place === 'me' && !target.projectId) throw new Error('A No project pane has no project to save to')
    const scope: QuickCommandScope = place === 'me' ? { type: 'project', projectId: target.projectId! } : { type: 'global' }
    const id = previous && from !== 'repository' ? previous.id : newQuickCommand(scope).id
    const command: QuickCommand = { ...content, id, scope }
    apply(hostId, null, await harnessRequest(HARNESS_METHODS.quickCommandSave, { place: 'own', command }, hostId))
  }
  if (!previous || (from === 'repository') === (place === 'repository')) return
  const removed =
    from === 'repository'
      ? await harnessRequest(HARNESS_METHODS.quickCommandRemove, { place: 'repo', folderId, id: previous.id }, hostId)
      : await harnessRequest(HARNESS_METHODS.quickCommandRemove, { place: 'own', id: previous.id }, hostId)
  apply(hostId, from === 'repository' ? folderId : null, removed)
}

/** Project commands first, then global ones; commands of other projects are hidden. */
export function commandsForProject(list: QuickCommand[], projectId: string | null) {
  return {
    project: list.filter((c) => c.scope.type === 'project' && c.scope.projectId === projectId),
    global: list.filter((c) => c.scope.type === 'global')
  }
}

export function newQuickCommand(scope: QuickCommandScope): QuickCommand {
  return { id: `quick-command-${crypto.randomUUID()}`, label: '', action: 'terminal-command', command: '', appendEnter: true, scope }
}

/** What a terminal command types: one line, so later lines never become a running program's stdin. */
export function quickCommandInput(command: { command: string; appendEnter: boolean }): string {
  const line = command.command
    .split(/\r\n|\r|\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join('; ')
  return command.appendEnter ? `${line}\r` : line
}

type TerminalCommand = Extract<RunnableQuickCommand, { action: 'terminal-command' }>

/** A terminal command typed into a running terminal (its right-click menu). */
export function typeTerminalCommand(terminalId: string, command: TerminalCommand): void {
  void harnessRequest(HARNESS_METHODS.terminalInput, { terminalId, data: quickCommandInput(command) })
}

/** A terminal command in a fresh terminal tab, as Orca's runQuickCommandInNewTab. */
export function runTerminalCommandInNewTab(folderId: string, command: TerminalCommand): void {
  void createTerminal(folderId, undefined, { command: quickCommandInput(command) })
}

/**
 * Why a quick command cannot run, or null when it can (docs/specs/agents-only-as-chats.md): an agent
 * command needs one of Zomfy's chat agents, not a guarded one, that the host (`agents`, its chat
 * agents as last listed) can run now. A host not heard from yet blocks nothing.
 */
export function quickCommandBlock(command: RunnableQuickCommand, agents: readonly ChatAgentInfo[]): string | null {
  if (command.action !== 'agent-prompt') return null
  const agent = command.agent
  if (!isChatAgentId(agent)) return t('{agent} is not one of Zomfy’s chat agents', { agent })
  const label = chatAgentLabel(agent)
  if (isGuardedChatAgent(agent)) return t('{agent} only takes messages you write yourself', { agent: label })
  const info = agents.find((a) => a.id === agent)
  if (info && info.status !== 'ready') return info.detail ?? t('{agent} cannot run on this host now', { agent: label })
  return null
}

/** `quickCommandBlock` against the chat agents of `hostId`, kept current. */
export function useQuickCommandBlock(hostId: HostId): (command: RunnableQuickCommand) => string | null {
  const { agents } = useChatAgents(hostId)
  return useCallback((command: RunnableQuickCommand) => quickCommandBlock(command, agents), [agents])
}
