import { useEffect, useMemo } from 'react'
import { Globe, Server, SquarePen, Workflow as WorkflowIcon } from 'lucide-react'
import { toast } from 'sonner'
import { HARNESS_METHODS, tuiAgentSpec, type ChatAgentId, type Workflow } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { createSession } from '@/features/threads'
import { allProjects, allFolders, floatingFolderId, useStore } from '@/session-store'
import { openStartTab } from '@/app/start-tabs'
import { type HostId, LOCAL_HOST } from '@/daemon/hosts'
import type { PickScope } from '@/lib/new-tab-pick'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { QuickCommandIcon } from '@/components/terminal/QuickCommandsButton'
import { PlaceMark, openRepoCommandsFile } from '@/components/terminal/QuickCommandPlaces'
import { useChatAgents } from '@/lib/chat-agents'
import { useDetectedAgents } from '@/lib/detected-agents'
import { launchAgentTerminal } from '@/lib/agent-terminal-launch'
import { REPO_QUICK_COMMANDS_PATH, commandsForProject, placeOf, repoCommandPin, runQuickCommandInNewTab, useFolderQuickCommands } from '@/lib/quick-commands'
import { openSshConnection, useSshConnections } from '@/lib/ssh-connections'
import { togglePin, unpin } from '@/lib/new-tab-pins'
import { getSetting, setSetting, useSetting } from '@/stores/settings-store'
import { newThreadStart, setNewThreadAgent } from '@/stores/new-thread-store'
import { createExternalStore } from '@/stores/external-store'
import { projectLabel } from '@/components/sidebar/folder-visibility'
import { shortcutLabel } from './tab-shortcuts'
import { openBrowserTab, openPanelTab } from './tab-model'
import { useProjectPanels } from './project-panels'
import { requestWorkflowRun } from './NewTabDialogs'
import { t } from '@/i18n/i18n'

// What the "+" menu can add, one hook per kind, shared by the menu and the pinned buttons beside it
// (docs/specs/new-tab-menu-and-pins.md). A pinned button calls only its own kind's hook.

export interface NewTabItem {
  /** The id it is pinned by; null when it cannot be pinned. */
  pin: string | null
  /** Its id in the quick pick's recent list: the pin id, or a name of its own. */
  id: string
  /** The quick pick's top-level branch it is listed under (docs/specs/panes-as-workspaces.md). */
  scope: PickScope
  /** The agent it starts, for its branch under Agent; its name there is `treeLabel`. */
  provider?: { id: string; label: string }
  /** Its name under its agent's branch, where the agent's name is the branch's (`New thread`). */
  treeLabel?: string
  /** English words the quick pick also finds it by, whatever the window's language. */
  keywords?: string
  /** The quick pick lists it first while its field is empty (New thread). */
  lead?: boolean
  /** Its name in the menu and the pinned button's tooltip. */
  label: string
  /** A small mark after its name in the quick pick (a repository's command). */
  mark?: React.ReactNode
  /** Its row's tooltip in the quick pick. */
  hint?: string
  /** The pinned button's text; none shows the icon only. */
  short?: string
  icon: React.ReactNode
  run: () => void
  disabled?: boolean
  /** Why it is disabled, under its name. */
  detail?: string
  shortcut?: string
}

// Each takes the pane's workspace, or null for a pane in no project: then only what needs no
// workspace is offered (a new chat, a new terminal whose dialog picks the folder).

function useFolderHost(folderId: string | null): HostId {
  return useStore((s) => allFolders(s).find((w) => w.id === folderId)?.hostId ?? LOCAL_HOST)
}

function failed(what: string) {
  return (error: unknown) => toast.error(what, { description: error instanceof Error ? error.message : String(error) })
}

// ── Pins ─────────────────────────────────────────────────────────────────

export function useNewTabPins(): string[] {
  return useSetting('newTabPins')
}

export function toggleNewTabPin(id: string): void {
  setSetting('newTabPins', togglePin(getSetting('newTabPins'), id))
}

export function unpinNewTabItem(id: string): void {
  setSetting('newTabPins', unpin(getSetting('newTabPins'), id))
}

// ── Chats ────────────────────────────────────────────────────────────────

/**
 * A new chat with `agent`: the focused pane's New thread tab, set to start in this workspace with the
 * person free to pick another place. The floating panel has no New thread tab, so the chat starts
 * there at once, as it always did.
 */
export function startNewChat(folderId: string | null, agent?: ChatAgentId): void {
  if (folderId && folderId === floatingFolderId()) {
    void createSession(folderId, agent ?? newThreadStart().agent).catch(failed(t('Could not start the thread')))
    return
  }
  if (agent) setNewThreadAgent(agent)
  // The focused pane's New thread tab (the pane whose "+" asked for it), set to start in this folder.
  openStartTab(folderId ? { folderId: folderId } : undefined)
}

/** The quick pick's first row: the New thread screen in the pane's place, with the agent last picked there. */
export function useNewThreadItem(folderId: string | null): NewTabItem {
  return useMemo(() => ({
    pin: null,
    id: 'new-thread',
    scope: 'agent',
    lead: true,
    keywords: 'new thread chat',
    label: t('New thread'),
    icon: <SquarePen className="size-4" />,
    run: () => startNewChat(folderId)
  }), [folderId])
}

export function useChatItems(folderId: string | null): NewTabItem[] {
  const { agents } = useChatAgents(useFolderHost(folderId))
  const others = agents.filter((a) => a.id !== 'claude' && a.status !== 'missing')
  return [
    {
      pin: 'chat:claude',
      id: 'chat:claude',
      scope: 'agent',
      keywords: 'new claude thread chat',
      label: t('New Claude Thread'),
      provider: { id: 'claude', label: 'Claude' },
      treeLabel: t('New thread'),
      short: t('{agent} chat', { agent: 'Claude' }),
      icon: <TuiAgentIcon agent="claude" size={14} />,
      run: () => startNewChat(folderId, 'claude')
    },
    ...others.map((agent) => ({
      pin: `chat:${agent.id}`,
      id: `chat:${agent.id}`,
      scope: 'agent' as const,
      keywords: `new ${agent.label} thread chat`,
      label: t('New {agent} Thread', { agent: agent.label }),
      provider: { id: agent.id, label: agent.label },
      treeLabel: t('New thread'),
      short: t('{agent} chat', { agent: agent.label }),
      icon: <TuiAgentIcon agent={agent.id} size={14} />,
      run: () => startNewChat(folderId, agent.id),
      disabled: agent.status !== 'ready',
      detail: agent.status === 'ready' ? undefined : (agent.detail ?? undefined)
    }))
  ]
}

// ── Terminal, agents, commands ───────────────────────────────────────────

export function useTuiAgentItems(folderId: string | null) {
  const detected = useDetectedAgents(useFolderHost(folderId))
  const agents = detected.kind === 'ready' && folderId ? detected.agents : []
  const items: NewTabItem[] = agents.map((agent) => {
    const label = tuiAgentSpec(agent)?.label ?? agent
    return {
      pin: `agent:${agent}`,
      id: `agent:${agent}`,
      scope: 'agent',
      keywords: `${agent} agent cli terminal`,
      label,
      provider: { id: agent, label },
      treeLabel: t('In a terminal'),
      short: label,
      icon: <TuiAgentIcon agent={agent} size={14} />,
      run: () => void launchAgentTerminal(folderId!, agent).catch(failed(t("Couldn't open a terminal")))
    }
  })
  return { detected, items }
}

/**
 * The person's own commands (the project's, then global), then the repository's from the tools'
 * folder's `.zomfy/quick-commands.yaml` (docs/specs/repo-zomfy-folder.md), each with the repository mark;
 * a file that cannot be read is one row in their place, the mark in the error colour.
 */
export function useCommandItems(folderId: string | null): NewTabItem[] {
  const hostId = useFolderHost(folderId)
  const projectId = useStore((s) => allFolders(s).find((w) => w.id === folderId)?.projectId ?? null)
  // A No project pane has no repository: its repository commands' pins stay greyed.
  const { own, repo } = useFolderQuickCommands(hostId, projectId ? folderId : null)
  const { project, global } = commandsForProject(own, projectId)
  if (!folderId) return []
  const mine: NewTabItem[] = [...project, ...global].map((command) => ({
    pin: `command:${command.id}`,
    id: `command:${command.id}`,
    scope: 'terminal' as const,
    keywords: 'command',
    label: command.label,
    short: command.label,
    icon: <QuickCommandIcon command={command} />,
    mark: <PlaceMark place={placeOf(command)} />,
    run: () => runQuickCommandInNewTab(folderId, command)
  }))
  const broken: NewTabItem[] = repo.error
    ? [
        {
          pin: null,
          id: 'repo-commands-error',
          scope: 'terminal',
          keywords: 'command repository',
          label: REPO_QUICK_COMMANDS_PATH,
          hint: repo.error.message,
          icon: <PlaceMark place="repository" broken />,
          run: () => openRepoCommandsFile(folderId)
        }
      ]
    : []
  const theirs: NewTabItem[] = repo.commands.map((command) => ({
    pin: repoCommandPin(command.id),
    id: repoCommandPin(command.id),
    scope: 'terminal' as const,
    keywords: 'command repository',
    label: command.label,
    short: command.label,
    icon: <QuickCommandIcon command={command} />,
    mark: <PlaceMark place="repository" />,
    run: () => runQuickCommandInNewTab(folderId, command)
  }))
  return [...mine, ...broken, ...theirs]
}

// ── Workflows ────────────────────────────────────────────────────────────

/** Each project's workflows, by `host:project`, fetched when a menu or pin first needs them. */
const workflowLists = createExternalStore<Record<string, Workflow[]>>({})
const loading = new Set<string>()

function loadWorkflows(hostId: HostId, projectId: string): void {
  const key = `${hostId}:${projectId}`
  if (loading.has(key)) return
  loading.add(key)
  harnessRequest(HARNESS_METHODS.workflowsList, { projectId }, hostId)
    .then((list) => workflowLists.update((all) => ({ ...all, [key]: list })))
    .catch(() => undefined)
    .finally(() => loading.delete(key))
}

export function useWorkflowItems(folderId: string | null, refresh = false): NewTabItem[] {
  const folder = useStore((s) => allFolders(s).find((w) => w.id === folderId) ?? null)
  const hostId = folder?.hostId ?? LOCAL_HOST
  const projectId = folder?.projectId ?? null
  const project = useStore((s) => (projectId ? allProjects(s.hosts).find((p) => p.hostId === hostId && p.id === projectId) : undefined))
  const key = `${hostId}:${projectId}`
  const list = workflowLists.use((all) => all[key])
  useEffect(() => {
    if (projectId && (refresh || !workflowLists.get()[key])) loadWorkflows(hostId, projectId)
  }, [hostId, projectId, key, refresh])
  if (!folderId || !projectId || !list) return []
  const projectName = project ? projectLabel(project) : ''
  return list.map((workflow) => ({
    pin: `workflow:${workflow.id}`,
    id: `workflow:${workflow.id}`,
    scope: 'agent' as const,
    keywords: `run workflow ${workflow.name}`,
    label: t('Run {name}…', { name: workflow.name }),
    short: workflow.name,
    icon: <WorkflowIcon className="size-4" />,
    run: () => requestWorkflowRun({ folderId: folderId, hostId, projectId, projectName, workflowId: workflow.id, name: workflow.name })
  }))
}

// ── SSH, browser, panels ─────────────────────────────────────────────────

export function useSshItems(folderId: string | null): NewTabItem[] {
  const connections = useSshConnections(useFolderHost(folderId)) ?? []
  if (!folderId) return []
  return [...connections]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((connection) => ({
      pin: `ssh:${connection.id}`,
      id: `ssh:${connection.id}`,
      scope: 'terminal' as const,
      keywords: 'ssh remote',
      label: connection.name,
      short: connection.name,
      icon: <Server className="size-4" />,
      run: () => void openSshConnection(folderId, connection.id).catch(failed(t("Couldn't open a terminal")))
    }))
}

export function useBrowserItems(folderId: string | null): NewTabItem[] {
  if (!folderId) return []
  return [
    {
      pin: 'browser',
      id: 'browser',
      scope: 'panel',
      keywords: 'new browser tab web',
      label: t('New Browser Tab'),
      icon: <Globe className="size-4" />,
      run: () => openBrowserTab(folderId),
      shortcut: shortcutLabel('tab.newBrowser') || undefined
    }
  ]
}

export function usePanelItems(folderId: string | null): NewTabItem[] {
  const panels = useProjectPanels()
  if (!folderId) return []
  return panels.map(({ id, label, icon: Icon }) => ({
    pin: id,
    id,
    scope: 'panel' as const,
    keywords: `panel ${id.replace(/^(panel|plugin):/, '')}`,
    label,
    icon: <Icon className="size-4" />,
    run: () => openPanelTab(folderId, id)
  }))
}
