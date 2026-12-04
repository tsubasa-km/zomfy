import { toast } from 'sonner'
import { HARNESS_METHODS, NOT_A_GIT_REPOSITORY, type Project } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { createSession } from '@/features/threads'
import { allProjects, getState, setDashboardOpen } from '@/session-store'
import type { HostId } from '@/features/projects'
import { selectWorkspace } from '@/app/thread-navigation'
import { setHarnessState } from '@/app/host-reactions'
import { closeSettings } from '@/stores/app-overlay-store'
import { setBoardOpen } from '@/stores/sidebar-store'
import { setTasks } from '@/stores/tasks-store'
import { defaultChatAgent } from '@/lib/default-chat-agent'
import { addSetup, addTarget, confirmNonGitFolder } from '@/lib/project-dialogs'
import { placeInProject } from '@/stores/project-catalog-store'
import { t } from '@/i18n/i18n'
import { projectLabel } from '@/components/sidebar/workspace-visibility'

// Orca's repo-add-actions + finishProjectAddWithDefaultCheckout: toast, then land in the project's
// own checkout; a new folder project also starts a chat with the default agent.

/** What the caller runs on its host; the result is compared with the projects known before. */
export async function completeProjectAdd(hostId: HostId, add: () => Promise<Project>): Promise<Project> {
  const known = new Set(allProjects().filter((p) => p.hostId === hostId).map((p) => p.id))
  const target = addTarget()
  const setup = addSetup()
  const project = await add()
  const alreadyAdded = known.has(project.id)
  const name = projectLabel({ ...project, hostId })
  if (target) {
    // "Add Workspace on Another Host": the folder joins that project instead of standing alone.
    // The folder is added either way; only its joining the project can fail, and says so.
    const placed = await placeInProject({ hostId: target.hostId, projectId: target.projectId }, { hostId, projectId: project.id }).then(
      () => true,
      (error: unknown) => {
        toast.error(t('Could not add it to {name}', { name: target.name }), { description: error instanceof Error ? error.message : String(error) })
        return false
      }
    )
    if (placed) {
      toast.success(t('Added to {name}', { name: target.name }), {
        description: t('{name} on {host}', { name, host: getState().hosts[hostId]?.label ?? hostId })
      })
    }
  } else if (alreadyAdded) toast.info(t('Project already added'), { description: name })
  else toast.success(project.kind === 'git' ? t('Project added') : t('Folder added'), { description: name })

  // The state broadcast may trail the reply; the primary workspace must be known to select it.
  const state = await harnessRequest(HARNESS_METHODS.stateGet, {}, hostId).catch(() => null)
  if (state) setHarnessState(hostId, state)
  // Set up for a thread about to start: the window stays where it is (docs/specs/projects-across-hosts.md).
  if (setup) {
    setup.onAdded({ hostId, projectId: project.id })
    return project
  }
  const workspaces = (state ?? getState().hosts[hostId]?.harness)?.workspaces ?? []
  const primary = workspaces.find((w) => w.projectId === project.id && w.isPrimary)
  if (primary) {
    selectWorkspace(primary.id)
    setDashboardOpen(false)
    setBoardOpen(false)
    setTasks({ open: false })
    closeSettings()
    if (!alreadyAdded && !target && project.kind === 'folder') {
      void createSession(primary.id, defaultChatAgent(), { hostId }).catch(() => undefined)
    }
  }
  return project
}

/**
 * Adds a folder the user picked. A folder outside git is not added until the user confirms it
 * (Orca's NonGitFolderDialog); returns null then. An older daemon ignores `requireGit` and adds it.
 */
export async function addPickedProject(hostId: HostId, path: string, extra: { displayName?: string; repos?: string[] } = {}): Promise<Project | null> {
  try {
    return await completeProjectAdd(hostId, () => harnessRequest(HARNESS_METHODS.projectAdd, { path, requireGit: true, ...extra }, hostId))
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes(NOT_A_GIT_REPOSITORY)) throw error
    confirmNonGitFolder({ hostId, path, ...extra })
    return null
  }
}

export function addFolderProject(hostId: HostId, path: string, extra: { displayName?: string; repos?: string[] } = {}): Promise<Project> {
  return completeProjectAdd(hostId, () => harnessRequest(HARNESS_METHODS.projectAdd, { path, ...extra }, hostId))
}
