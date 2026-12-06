import { useMemo, useState } from 'react'
import { ChevronDown, Folder, GitBranchPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { HARNESS_METHODS } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { createSession, type ChatImage } from '@/features/threads'
import {
  allProjects,
  allWorkspaces,
  getState,
  useStore
} from '@/session-store'
import type { HostId } from '@/daemon/hosts'
import { groupOfTab, layoutFor, placeTab } from '@/stores/tab-layout-store'
import { removeStartTab, setStartTab, useStartTab } from '@/stores/start-tab-store'
import { THIS_WINDOW } from '@/lib/layout-key'
import { patchChatSession } from '@/stores/chat-store'
import { newThreadDraftId, type NewThreadStart } from '@/stores/new-thread-store'
import { setSessionOptions, submitPrompt } from '@/chat-actions'
import { announceSent } from '@/lib/chat-after-send'
import { suggestWorkspaceName } from '@/lib/workspace-name-suggestion'
import { useSetting } from '@/stores/settings-store'
import { projectLabel, sortProjects, workspaceLabel } from '@/components/sidebar/workspace-visibility'
import { sortedHosts } from '@/components/settings/HostsPane'
import { defaultHostId } from '@/lib/default-host'
import { NewThreadComposer } from '@/components/native-chat/NewThreadComposer'
import { ProjectPicker, projectKey } from '@/components/projects/ProjectPicker'
import { HostPicker } from '@/components/projects/HostPicker'
import { listedProjects, type ListedProject } from '@/lib/catalog-projects'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import { openAddProjectDialog } from '@/lib/project-dialogs'
import { cloneUrlOf, pickHost } from '@/lib/thread-host'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { t } from '@/i18n/i18n'

// The "New thread" tab, as in the Claude apps: type and go. With no project picked the chat starts in
// its own scratch folder, and its agent moves it into a project when the work needs one
// (move_chat). With a project picked it starts there: in a worktree of its own for a git project,
// so chats working at once never edit the same checkout. The composer is an open chat's own
// (NewThreadComposer); under it, as under T3 Code's new thread, sits where the thread starts.


/** The host last chosen here, kept while the window is open (docs/specs/projects-across-hosts.md). */
let lastChosenHost: HostId | null = null

/**
 * Opens the setup dialog for `project` on `hostId`: its remote prefilled from its main location, and
 * its own account. `onAdded` hears the new location.
 */
async function setUpOn(project: ListedProject, hostId: HostId, onAdded: (key: string) => void): Promise<void> {
  const main = project.locations[0]!
  let url = ''
  if (main.kind === 'git') {
    const inspection = await harnessRequest(HARNESS_METHODS.projectInspectFolder, { path: main.path }, main.hostId).catch(() => null)
    url = cloneUrlOf(inspection?.remote)
  }
  openAddProjectDialog({
    hostId,
    step: main.kind === 'git' ? 'clone' : 'start',
    linkTo: { hostId: main.hostId, projectId: main.id, name: projectLabel(main) },
    setup: {
      kind: main.kind,
      url,
      ...(main.hostingAccount ? { account: main.hostingAccount } : {}),
      onAdded: (location) => onAdded(projectKey({ hostId: location.hostId, id: location.projectId }))
    }
  })
}

/** A pane's New thread tab (`tabId`), where its thread starts kept with it (stores/start-tab-store). */
export function QuickStart({ tabId }: { tabId: string }) {
  const hosts = useStore((s) => s.hosts)
  const connected = sortedHosts(hosts).filter((h) => h.connection.kind === 'connected')
  const catalog = useProjectCatalog()
  const [hostId, setChosenHost] = useState<HostId | null>(lastChosenHost)
  const setHostId = (id: HostId) => {
    lastChosenHost = id
    setChosenHost(id)
  }
  const [busy, setBusy] = useState(false)
  useSetting('defaultHost')
  const defaultHost = defaultHostId()
  const target = hostId && connected.some((h) => h.id === hostId) ? hostId : defaultHost

  // Where the chat starts: a workspace the person came from that has nothing open, else the project picked here, else a scratch folder.
  const projects = connected.flatMap((h) => sortProjects(h.harness?.projects ?? []).map((p) => ({ ...p, hostId: h.id })))
  const startTab = useStartTab(tabId)
  const project = projects.find((p) => p.hostId === startTab?.project?.hostId && p.id === startTab.project.projectId) ?? null
  const workspaceId = startTab?.workspaceId ?? null
  const setStartWorkspace = (id: string | null) => setStartTab(tabId, { workspaceId: id })
  const setStartProject = (key: string | null) => {
    const location = key ? projects.find((p) => projectKey(p) === key) : undefined
    setStartTab(tabId, { project: location ? { hostId: location.hostId, projectId: location.id } : null })
  }
  const workspace = useStore((s) => (workspaceId ? (allWorkspaces(s).find((w) => w.id === workspaceId) ?? null) : null))
  const workspaceProject = workspace ? allProjects(hosts).find((p) => p.hostId === workspace.hostId && p.id === workspace.projectId) : undefined
  // The chip offers the project's other workspaces, so a chat can start beside the one it came from.
  const everyWorkspace = useStore((s) => allWorkspaces(s))
  const siblings = useMemo(
    () => (workspace?.projectId ? everyWorkspace.filter((w) => w.hostId === workspace.hostId && w.projectId === workspace.projectId) : []),
    [everyWorkspace, workspace]
  )
  // Leaving the workspace keeps its project picked, so "somewhere else" starts from the same project.
  const startElsewhere = () => {
    setStartProject(workspaceProject ? projectKey(workspaceProject) : null)
    setStartWorkspace(null)
  }
  // The project picked (or the workspace's), as one entry whatever hosts it is on, for the host chip.
  const listed = useMemo(() => listedProjects(connected, catalog), [connected, catalog])
  const shownProject = workspace ? workspaceProject : project
  const entry = shownProject ? (listed.find((e) => e.locations.some((l) => l.hostId === shownProject.hostId && l.id === shownProject.id)) ?? null) : null
  const shownHost = workspace?.hostId ?? project?.hostId ?? target
  const pickProject = (key: string | null) => {
    const location = key ? projects.find((p) => projectKey(p) === key) : undefined
    if (location) setHostId(location.hostId)
    setStartProject(key)
  }
  // A host the project is not on sets it up there first; the host chip follows the pick once done.
  const pickThreadHost = (id: HostId) => {
    const pick = pickHost(entry?.locations ?? null, id)
    if (workspace) {
      setStartWorkspace(null)
      setStartProject(workspaceProject ? projectKey(workspaceProject) : null)
    }
    if (pick.kind === 'host') setHostId(id)
    else if (pick.kind === 'ready') pickProject(projectKey(pick.location))
    else if (entry) void setUpOn(entry, id, pickProject)
  }
  // A git project's thread gets a worktree of its own; until it exists, the main checkout stands in for its files and commands.
  const projectFolder = useStore((s) =>
    project ? (allWorkspaces(s).find((w) => w.hostId === project.hostId && w.projectId === project.id && w.isPrimary)?.id ?? null) : null
  )

  async function start(text: string, images: ChatImage[], choice: NewThreadStart, again: boolean) {
    if (busy) return false
    setBusy(true)
    // The words leave the box at once; a start that fails gives them back.
    patchChatSession(newThreadDraftId(tabId), { draft: '', draftImages: [] })
    // The thread takes this tab's place, unless sent with Shift: New thread stays for the next one.
    const stay = again
    const slot = groupOfTab(layoutFor(THIS_WINDOW), tabId)
    const index = slot?.tabOrder.indexOf(tabId) ?? -1
    try {
      let place: { id: string; hostId: HostId }
      if (workspace) place = workspace
      else if (project?.kind === 'git') {
        const created = await harnessRequest(
          HARNESS_METHODS.workspaceCreate,
          { projectId: project.id, name: suggestWorkspaceName(), runSetup: true },
          project.hostId
        )
        place = { id: created.id, hostId: project.hostId }
      } else if (project) {
        const primary = allWorkspaces(getState()).find((w) => w.hostId === project.hostId && w.projectId === project.id && w.isPrimary)
        if (!primary) throw new Error(t('The project has no folder to start a thread in.'))
        place = primary
      } else {
        const scratch = await harnessRequest(HARNESS_METHODS.workspaceCreateScratch, {}, target)
        place = { id: scratch.id, hostId: target }
      }
      const { agent, options, threadOptions } = choice
      const sessionId = await createSession(place.id, agent, { hostId: place.hostId, focus: !stay, permissionMode: options.permissionMode, threadOptions })
      // The session's options are what its next turn launches with: set before the prompt goes, they are the first turn's.
      if (!threadOptions && agent === 'claude' && (options.model !== null || options.effort !== null)) {
        await setSessionOptions(sessionId, { model: options.model, effort: options.effort })
      }
      submitPrompt(sessionId, text, images)
      if (workspaceId) setStartWorkspace(null)
      if (stay) announceSent(sessionId)
      else {
        if (slot && index !== -1) placeTab(THIS_WINDOW, sessionId, slot.id, index)
        removeStartTab(tabId)
      }
      return true
    } catch (error) {
      patchChatSession(newThreadDraftId(tabId), (c) => ({
        draft: c.draft.trim() ? `${text}\n\n${c.draft}` : text,
        draftImages: [...images, ...c.draftImages]
      }))
      toast.error(t('Could not start the thread'), { description: error instanceof Error ? error.message : String(error) })
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="m-auto flex w-full max-w-(--chat-content-max-width) flex-col gap-4 px-3 py-6 sm:px-4" data-quick-start>
      <h1 className="text-center text-lg font-medium text-foreground">{t('What should we work on?')}</h1>
      <div className="flex flex-col gap-1.5 select-none">
        <NewThreadComposer
          tabId={tabId}
          hostId={workspace?.hostId ?? project?.hostId ?? target}
          workspaceId={workspace?.id ?? projectFolder}
          projectId={shownProject?.id ?? null}
          threadDefaults={shownProject?.threadDefaults}
          busy={busy}
          onStart={start}
        />
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1 px-1" data-quick-start-strip>
          <div className="flex min-w-0 items-center gap-1">
            {workspace ? (
              // The person came from this workspace; the chip gives the choice back.
              <span
                className="inline-flex h-7 min-w-0 items-center gap-1 rounded-md bg-accent/60 pr-0.5 pl-2 text-xs text-foreground"
                data-quick-start-workspace
              >
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="flex min-w-0 items-center gap-1 rounded-sm hover:text-foreground"
                      aria-label={t('Choose where the thread starts')}
                      title={t('Choose where the thread starts')}
                      data-quick-start-workspace-menu
                    >
                      <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 truncate">
                        {workspaceProject ? projectLabel(workspaceProject) : workspaceLabel(workspace)}
                        {workspaceProject && workspace.branch ? ` · ${workspace.branch}` : ''}
                      </span>
                      <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-w-80">
                    {siblings.map((w) => (
                      <DropdownMenuItem key={w.id} data-quick-start-sibling={w.id} onSelect={() => setStartWorkspace(w.id)}>
                        <Folder className="size-4" />
                        <span className="min-w-0 flex-1 truncate">{w.branch ?? workspaceLabel(w)}</span>
                        {w.id === workspace.id ? <span className="text-xs text-muted-foreground">{t('Current')}</span> : null}
                      </DropdownMenuItem>
                    ))}
                    {workspaceProject?.kind === 'git' && (
                      <DropdownMenuItem data-quick-start-new-worktree onSelect={startElsewhere}>
                        <GitBranchPlus className="size-4" />
                        {t('New worktree')}
                      </DropdownMenuItem>
                    )}
                    {siblings.length > 0 || workspaceProject?.kind === 'git' ? <DropdownMenuSeparator /> : null}
                    <DropdownMenuItem
                      data-quick-start-elsewhere
                      onSelect={() => {
                        setStartProject(null)
                        setStartWorkspace(null)
                      }}
                    >
                      <X className="size-4" />
                      {t('Another project or host…')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <button
                  type="button"
                  aria-label={t('Start somewhere else')}
                  title={t('Start somewhere else')}
                  className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={startElsewhere}
                >
                  <X className="size-3" />
                </button>
              </span>
            ) : (
              // Choosing and creating a project are one control: its list ends with add, clone and create.
              <ProjectPicker value={project ? projectKey(project) : null} onChange={pickProject} hostId={shownHost} />
            )}
            <HostPicker
              hosts={connected}
              value={shownHost}
              setUpOn={entry ? new Set(entry.locations.map((l) => l.hostId)) : null}
              onChange={pickThreadHost}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
