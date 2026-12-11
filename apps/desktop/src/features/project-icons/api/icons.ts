import { HARNESS_METHODS, type ProjectIconChoice, type ProjectIconImage } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { ProjectRef } from '@/features/projects'

/** The project's icon on its host now; with `choice`, the one that choice would give (null: automatic). */
export async function loadProjectIcon(project: ProjectRef, choice?: ProjectIconChoice | null): Promise<ProjectIconImage | null> {
  return (await harnessRequest(HARNESS_METHODS.projectIconGet, { projectId: project.projectId, ...(choice === undefined ? {} : { choice }) }, project.hostId)).icon
}

/** The images found in the project's folder, best first. */
export async function loadProjectIconCandidates(project: ProjectRef): Promise<ProjectIconImage[]> {
  return (await harnessRequest(HARNESS_METHODS.projectIconCandidates, { projectId: project.projectId }, project.hostId)).icons
}
