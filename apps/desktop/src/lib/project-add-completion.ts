import { toast } from 'sonner'
import { NOT_A_GIT_REPOSITORY, type HostingAccountRef, type Project } from '@zomfy/protocol'
import { createSession } from '@/features/threads'
import { addProjectOnHost, createProjectOnHost, loadHostState } from '@/features/add-project'
import { allProjects, getState, setDashboardOpen } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { selectFolder } from '@/app/thread-navigation'
import { openStartTab } from '@/app/start-tabs'
import { setHarnessState } from '@/app/host-reactions'
import { closeSettings } from '@/stores/app-overlay-store'
import { setBoardOpen } from '@/stores/sidebar-store'
import { setTasks } from '@/stores/tasks-store'
import { closePagesBesideSidebar } from '@/lib/app-pages'
import { defaultChatAgent } from '@/lib/default-chat-agent'
import { confirmNonGitFolder, type ProjectSetup } from '@/lib/project-dialogs'
import { placeInProject } from '@/stores/project-catalog-store'
import { t } from '@/i18n/i18n'
import { projectLabel } from '@/components/sidebar/folder-visibility'

// What happens in the window once a project is added, created or set up on its host.

type AddExtra = { displayName?: string; repos?: string[]; hostingAccount?: HostingAccountRef }

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The host's state as it is now: the broadcast may trail the reply, and the project must be known to go to it. */
async function catchUp(hostId: HostAddress) {
  const state = await loadHostState(hostId).catch(() => null)
  if (state) setHarnessState(hostId, state)
  return state ?? getState().hosts[hostId]?.harness
}

/** Nothing hides the panes: every page over or in place of them closes. */
function showPanes(): void {
  setDashboardOpen(false)
  setBoardOpen(false)
  setTasks({ open: false })
  closeSettings()
  closePagesBesideSidebar()
}

/**
 * Orca's repo-add-actions + finishProjectAddWithDefaultCheckout: toast, then land in the project's
 * own checkout; a new folder project also starts a chat with the default agent.
 */
export async function completeProjectAdd(hostId: HostAddress, add: () => Promise<Project>): Promise<Project> {
  const known = new Set(allProjects().filter((p) => p.hostId === hostId).map((p) => p.id))
  const project = await add()
  const alreadyAdded = known.has(project.id)
  const name = projectLabel({ ...project, hostId })
  if (alreadyAdded) toast.info(t('Project already added'), { description: name })
  else toast.success(project.kind === 'git' ? t('Project added') : t('Folder added'), { description: name })

  const state = await catchUp(hostId)
  const primary = state?.folders.find((w) => w.projectId === project.id && w.isPrimary)
  if (primary) {
    selectFolder(primary.id)
    showPanes()
    if (!alreadyAdded && project.kind === 'folder') {
      void createSession(primary.id, defaultChatAgent(), { hostId }).catch(() => undefined)
    }
  }
  return project
}

/** Makes the project and brings up its New thread tab, whose id is returned: what the project is for is said there (docs/specs/projects-by-name.md). */
export async function completeProjectCreate(hostId: HostAddress, params: { folder: string; displayName?: string }): Promise<string> {
  const project = await createProjectOnHost(hostId, params)
  await catchUp(hostId)
  showPanes()
  return openStartTab({ project: { hostId, projectId: project.id } })
}

/** Joins what `add` made on the setup's host to its project; the window stays where it is (docs/specs/projects-across-hosts.md). */
export async function completeProjectSetup(setup: ProjectSetup, add: () => Promise<Project>): Promise<void> {
  const { hostId, project: target } = setup
  const project = await add()
  // The folder is added either way; only its joining the project can fail, and says so.
  await placeInProject({ hostId: target.hostId, projectId: target.projectId }, { hostId, projectId: project.id }).then(
    () =>
      toast.success(t('Added to {name}', { name: target.name }), {
        description: t('{name} on {host}', { name: projectLabel({ ...project, hostId }), host: getState().hosts[hostId]?.label ?? hostId })
      }),
    (error: unknown) => toast.error(t('Could not add it to {name}', { name: target.name }), { description: reason(error) })
  )
  await catchUp(hostId)
  setup.onAdded({ hostId, projectId: project.id })
}

/**
 * Adds a folder the user picked. A folder outside git is not added until the user confirms it
 * (Orca's NonGitFolderDialog); returns null then.
 */
export async function addPickedProject(hostId: HostAddress, path: string, extra: AddExtra = {}): Promise<Project | null> {
  try {
    return await completeProjectAdd(hostId, () => addProjectOnHost(hostId, { path, requireGit: true, ...extra }))
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes(NOT_A_GIT_REPOSITORY)) throw error
    confirmNonGitFolder({ hostId, path, ...(extra.displayName ? { displayName: extra.displayName } : {}) })
    return null
  }
}

export function addFolderProject(hostId: HostAddress, path: string, extra: AddExtra = {}): Promise<Project> {
  return completeProjectAdd(hostId, () => addProjectOnHost(hostId, { path, ...extra }))
}
