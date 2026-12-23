import type { HostingAccountRef } from '@zomfy/protocol'
import { allProjects, findFolder, type HostedProject } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { createExternalStore } from '@/stores/external-store'
import { openNewFolder } from '@/stores/tasks-store'
import { placeForNew } from '@/lib/front-tab'

// Orca's activeModal 'add-repo' / 'confirm-non-git-folder' and the new-workspace composer, openable
// from anywhere (sidebar, onboarding, the empty view, Mod+N); ProjectDialogs mounts them once.

export interface NewProjectRequest {
  hostId?: HostAddress
}

/**
 * Sets `project` up on `hostId` for a thread (docs/specs/projects-across-hosts.md): cloned or opened
 * there and joined to the project; the window stays where it is.
 */
export interface ProjectSetup {
  hostId: HostAddress
  project: { hostId: HostAddress; projectId: string; name: string }
  kind: 'git' | 'folder'
  /** The remote to clone, from the project's main location; empty when it has none. */
  url: string
  /** The project's own GitHub or GitLab account, offered first. */
  account?: HostingAccountRef
  /** Hears the new location. */
  onAdded: (location: { hostId: HostAddress; projectId: string }) => void
}

export interface NonGitFolderRequest {
  hostId: HostAddress
  path: string
  /** The name the New project dialog was given. */
  displayName?: string
}

const newProjectRequests = createExternalStore<NewProjectRequest | null>(null)
const projectSetups = createExternalStore<ProjectSetup | null>(null)
const nonGitFolderRequests = createExternalStore<NonGitFolderRequest | null>(null)
const publishRequests = createExternalStore<HostedProject | null>(null)

export const useNewProjectRequest = () => newProjectRequests.use((r) => r)
export const useProjectSetup = () => projectSetups.use((r) => r)
export const usePublishRequest = () => publishRequests.use((r) => r)
export const useNonGitFolderRequest = () => nonGitFolderRequests.use((r) => r)

/** The New project dialog, on `hostId` when given, else on the host of the folder in front. */
export function openNewProjectDialog(hostId?: HostAddress): void {
  newProjectRequests.set(hostId ? { hostId } : {})
}

export function closeNewProjectDialog(): void {
  newProjectRequests.set(null)
}

export function setUpProject(setup: ProjectSetup | null): void {
  projectSetups.set(setup)
}

export function openPublishDialog(project: HostedProject | null): void {
  publishRequests.set(project)
}

export function confirmNonGitFolder(request: NonGitFolderRequest | null): void {
  nonGitFolderRequests.set(request)
}

/**
 * Orca's Mod+N composer: the given project, else the active workspace's, else the host's (or any)
 * first one. With no project at all it opens New project instead, as Orca's empty composer does.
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
    openNewProjectDialog(opts.hostId)
    return
  }
  openNewFolder({ project })
}
