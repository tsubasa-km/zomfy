import type { HostingAccountRef } from '@zomfy/protocol'
import { allProjects, findFolder, type HostedProject } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { createExternalStore } from '@/stores/external-store'
import { openNewFolder } from '@/stores/tasks-store'
import { placeForNew } from '@/lib/front-tab'

// Orca's activeModal 'add-repo' / 'confirm-non-git-folder' and the new-workspace composer, openable
// from anywhere (sidebar, onboarding, the empty view, Mod+N); ProjectDialogs mounts them once.

export type AddProjectStep = 'start' | 'clone' | 'create'

export interface AddProjectRequest {
  hostId?: HostAddress
  step: AddProjectStep
  /** Adds the folder to this project as a workspace on another host, instead of as a project of its own. */
  linkTo?: { hostId: HostAddress; projectId: string; name: string }
  /**
   * Sets the `linkTo` project up on the request's host (docs/specs/projects-across-hosts.md): the
   * host is fixed, only Clone (prefilled) and Open folder are offered, the window stays where it is,
   * and `onAdded` hears the new location.
   */
  setup?: ProjectSetup
  /** Reopening with the same options still resets the dialog. */
  nonce: number
}

export interface ProjectSetup {
  kind: 'git' | 'folder'
  /** The remote to clone, from the project's main location; empty when it has none. */
  url: string
  /** The project's own GitHub or GitLab account, offered first. */
  account?: HostingAccountRef
  onAdded: (location: { hostId: HostAddress; projectId: string }) => void
}

export interface NonGitFolderRequest {
  hostId: HostAddress
  path: string
  /** The display name the Add a project dialog was given. */
  displayName?: string
}

const addProjectRequests = createExternalStore<AddProjectRequest | null>(null)
const nonGitFolderRequests = createExternalStore<NonGitFolderRequest | null>(null)
const publishRequests = createExternalStore<HostedProject | null>(null)
let nonce = 0

export const useAddProjectRequest = () => addProjectRequests.use((r) => r)
export const usePublishRequest = () => publishRequests.use((r) => r)
export const useNonGitFolderRequest = () => nonGitFolderRequests.use((r) => r)

export function openAddProjectDialog(
  opts: { hostId?: HostAddress; step?: AddProjectStep; linkTo?: AddProjectRequest['linkTo']; setup?: ProjectSetup } = {}
): void {
  addProjectRequests.set({
    ...(opts.hostId ? { hostId: opts.hostId } : {}),
    ...(opts.linkTo ? { linkTo: opts.linkTo } : {}),
    ...(opts.setup ? { setup: opts.setup } : {}),
    step: opts.step ?? 'start',
    nonce: ++nonce
  })
}

/** The project the open Add dialog files its folder under, if any (read when the add completes). */
export function addTarget(): AddProjectRequest['linkTo'] | null {
  return addProjectRequests.get()?.linkTo ?? null
}

/** The setup the open Add dialog runs, if any (read when the add completes). */
export function addSetup(): ProjectSetup | null {
  return addProjectRequests.get()?.setup ?? null
}

export function closeAddProjectDialog(): void {
  addProjectRequests.set(null)
}

export function openPublishDialog(project: HostedProject | null): void {
  publishRequests.set(project)
}

export function confirmNonGitFolder(request: NonGitFolderRequest | null): void {
  nonGitFolderRequests.set(request)
}

/**
 * Orca's Mod+N composer: the given project, else the active workspace's, else the host's (or any)
 * first one. With no project at all it opens Add Project instead, as Orca's empty composer does.
 */
export function openNewFolderDialog(opts: { projectId?: string; hostId?: HostAddress } = {}): void {
  const projects = allProjects()
  const onHost = (hostId: HostAddress) => projects.filter((p) => p.hostId === hostId)
  const active = findFolder(placeForNew() ?? '')
  const project =
    (opts.projectId ? projects.find((p) => p.id === opts.projectId && (!opts.hostId || p.hostId === opts.hostId)) : undefined) ??
    (active?.projectId && (!opts.hostId || active.hostId === opts.hostId)
      ? projects.find((p) => p.id === active.projectId && p.hostId === active.hostId)
      : undefined) ??
    (opts.hostId ? onHost(opts.hostId)[0] : projects[0])
  if (!project) {
    openAddProjectDialog(opts.hostId ? { hostId: opts.hostId } : {})
    return
  }
  openNewFolder({ project })
}
