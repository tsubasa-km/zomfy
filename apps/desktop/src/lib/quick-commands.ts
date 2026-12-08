import { useEffect, useSyncExternalStore } from 'react'
import {
  HARNESS_METHODS,
  type QuickCommand,
  type QuickCommandList,
  type QuickCommandScope,
  type RepoQuickCommand
} from '@zomfy/protocol'
import { createTerminal, harnessRequest } from '@/daemon-connection'
import type { HostId } from '@/daemon/hosts'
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
}

const byHost = new Map<HostId, QuickCommand[]>()
const byFolder = new Map<string, RepoCommands>()
const listeners = new Set<() => void>()
const EMPTY: QuickCommand[] = []
const NO_REPO: RepoCommands = { commands: [] }

function changed(): void {
  for (const listener of listeners) listener()
}

function set(hostId: HostId, list: QuickCommand[]): void {
  byHost.set(hostId, list)
  changed()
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
  return { own, repo: list.repoError ? { commands, error: list.repoError } : { commands } }
}

export function loadQuickCommands(hostId: HostId, folderId: string | null = null): Promise<void> {
  return harnessRequest(HARNESS_METHODS.quickCommandsList, { folderId }, hostId).then(
    (list) => {
      const { own, repo } = splitQuickCommandList(list)
      byHost.set(hostId, own)
      if (folderId) {
        const key = folderKey(hostId, folderId)
        // Polled: an unchanged file leaves the same object, so nothing renders again.
        if (JSON.stringify(byFolder.get(key)) !== JSON.stringify(repo)) byFolder.set(key, repo)
      }
      changed()
    },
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

export async function saveQuickCommand(hostId: HostId, command: QuickCommand): Promise<void> {
  set(hostId, await harnessRequest(HARNESS_METHODS.quickCommandSave, { command }, hostId))
}

export async function removeQuickCommand(hostId: HostId, id: string): Promise<void> {
  set(hostId, await harnessRequest(HARNESS_METHODS.quickCommandRemove, { id }, hostId))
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

/** Context menu: terminal commands go to this terminal; agent prompts start their agent in a new tab. */
export function runQuickCommandInTerminal(terminalId: string, folderId: string, command: RunnableQuickCommand): void {
  if (command.action === 'agent-prompt') {
    void createTerminal(folderId, undefined, { agent: command.agent, prompt: command.prompt })
    return
  }
  void harnessRequest(HARNESS_METHODS.terminalInput, { terminalId, data: quickCommandInput(command) })
}

/** Tab-strip button: every command gets a fresh tab, as Orca's runQuickCommandInNewTab. */
export function runQuickCommandInNewTab(folderId: string, command: RunnableQuickCommand): void {
  void createTerminal(
    folderId,
    undefined,
    command.action === 'agent-prompt' ? { agent: command.agent, prompt: command.prompt } : { command: quickCommandInput(command) }
  )
}
