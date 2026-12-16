import { HARNESS_METHODS, type FolderRequests, type HarnessState, type Project } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'

type AddProjectParams = FolderRequests[typeof HARNESS_METHODS.projectAdd]['params']

/** Adds the folder at `params.path` on `hostId` as a project, or returns the project that already holds it. */
export function addProjectOnHost(hostId: HostAddress, params: AddProjectParams): Promise<Project> {
  return harnessRequest(HARNESS_METHODS.projectAdd, params, hostId)
}

/** The host's projects and folders now, for a caller that cannot wait for the state broadcast. */
export function loadHostState(hostId: HostAddress): Promise<HarnessState> {
  return harnessRequest(HARNESS_METHODS.stateGet, {}, hostId)
}
