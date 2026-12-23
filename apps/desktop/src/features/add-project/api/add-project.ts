import { HARNESS_METHODS, type FolderInspection, type FolderRequests, type HarnessState, type HostingRemoteInfo, type Project, type ProjectCreationDefaults } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'

type AddProjectParams = FolderRequests[typeof HARNESS_METHODS.projectAdd]['params']
type CloneProjectParams = FolderRequests[typeof HARNESS_METHODS.projectClone]['params']
type CreateProjectParams = FolderRequests[typeof HARNESS_METHODS.projectCreate]['params']
type PublishProjectParams = FolderRequests[typeof HARNESS_METHODS.projectPublish]['params']

/** Adds the folder at `params.path` on `hostId` as a project, or returns the project that already holds it. */
export function addProjectOnHost(hostId: HostAddress, params: AddProjectParams): Promise<Project> {
  return harnessRequest(HARNESS_METHODS.projectAdd, params, hostId)
}

/** Makes a folder in the host's Projects folder and adds it as a project; fails with FOLDER_NOT_EMPTY for one with files. */
export function createProjectOnHost(hostId: HostAddress, params: CreateProjectParams): Promise<Project> {
  return harnessRequest(HARNESS_METHODS.projectCreate, params, hostId)
}

/** Clones `params.url` into the host's Projects folder, or `params.parentPath`, and adds it as a project. */
export function cloneProjectOnHost(hostId: HostAddress, params: CloneProjectParams): Promise<Project> {
  return harnessRequest(HARNESS_METHODS.projectClone, params, hostId)
}

/** The GitHub or GitLab repository a URL names, as the host's gh and glab know it; null for any other. */
export function remoteOfUrl(hostId: HostAddress, url: string): Promise<HostingRemoteInfo | null> {
  return harnessRequest(HARNESS_METHODS.hostingRemoteOf, { url }, hostId)
}

/** Publishes a git project with no remote to GitHub; a failure says why and changes nothing on the host. */
export function publishProject(hostId: HostAddress, params: PublishProjectParams): Promise<Project> {
  return harnessRequest(HARNESS_METHODS.projectPublish, params, hostId)
}

/** What a folder on the host is, `~` expanded there: whether it exists, its remote, what is in it. */
export function inspectHostFolder(hostId: HostAddress, path: string): Promise<FolderInspection> {
  return harnessRequest(HARNESS_METHODS.projectInspectFolder, { path }, hostId)
}

/** The host's Projects folder as it is now, and whether git is there. */
export function projectDefaults(hostId: HostAddress): Promise<ProjectCreationDefaults> {
  return harnessRequest(HARNESS_METHODS.projectCreationDefaults, {}, hostId)
}

/** The host's projects and folders now, for a caller that cannot wait for the state broadcast. */
export function loadHostState(hostId: HostAddress): Promise<HarnessState> {
  return harnessRequest(HARNESS_METHODS.stateGet, {}, hostId)
}
