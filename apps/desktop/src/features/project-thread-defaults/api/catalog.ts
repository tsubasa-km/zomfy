import { HARNESS_METHODS, type ProjectThreadAgent, type ProjectThreadCatalog } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostId } from '@/features/projects'

export function loadProjectThreadCatalog(hostId: HostId, projectId: string, agent: ProjectThreadAgent, model: string | null): Promise<ProjectThreadCatalog> {
  return harnessRequest(HARNESS_METHODS.projectThreadCatalog, { projectId, agent, model }, hostId)
}
